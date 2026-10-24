import { describe, expect, it, vi } from 'vitest';
import { embedViaOpenAi } from './openaiEmbed.js';

/**
 * Tests for the OpenAI wire protocol's embeddings endpoint.
 *
 * It was at **0%** — `services/vectors/vectorIndexer.ts` reaches it through a runtime
 * adapter, and the vectors route tests stub the embedder, so the protocol itself had no
 * test at all. `fetchImpl` is the seam, so nothing here touches the network.
 */

/** A fetch double returning `body` as JSON, recording what it was asked. */
function jsonFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), ...(init ? { init } : {}) });
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      json: async () => body,
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('embedViaOpenAi', () => {
  it('posts the texts and returns the vectors in order', async () => {
    const { impl, calls } = jsonFetch({ data: [{ embedding: [1, 2] }, { embedding: [3, 4] }] });

    const vectors = await embedViaOpenAi({
      endpoint: 'http://llm.test',
      modelId: 'nomic-embed-text',
      texts: ['a', 'b'],
      fetchImpl: impl,
    });

    expect(vectors).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(calls[0]?.url).toBe('http://llm.test/v1/embeddings');
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ model: 'nomic-embed-text', input: ['a', 'b'] });
  });

  it('makes no request for an empty input list', async () => {
    const { impl, calls } = jsonFetch({ data: [] });

    expect(await embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: [], fetchImpl: impl })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('normalises a trailing slash on the endpoint', async () => {
    const { impl, calls } = jsonFetch({ data: [{ embedding: [1] }] });

    await embedViaOpenAi({ endpoint: 'http://llm.test///', modelId: 'm', texts: ['a'], fetchImpl: impl });

    expect(calls[0]?.url).toBe('http://llm.test/v1/embeddings');
  });

  it('merges caller headers over the JSON content type', async () => {
    const { impl, calls } = jsonFetch({ data: [{ embedding: [1] }] });

    await embedViaOpenAi({
      endpoint: 'http://llm.test',
      modelId: 'm',
      texts: ['a'],
      headers: { Authorization: 'Bearer sk-x' },
      fetchImpl: impl,
    });

    expect(calls[0]?.init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer sk-x' });
  });

  it('carries the abort signal to the request', async () => {
    const { impl, calls } = jsonFetch({ data: [{ embedding: [1] }] });
    const controller = new AbortController();

    await embedViaOpenAi({
      endpoint: 'http://llm.test',
      modelId: 'm',
      texts: ['a'],
      fetchImpl: impl,
      signal: controller.signal,
    });

    expect(calls[0]?.init?.signal).toBe(controller.signal);
  });

  it('orders the vectors by `index` when the server sends one', async () => {
    // A batched reply is not required to be in request order, so `index` wins when present.
    const { impl } = jsonFetch({
      data: [
        { index: 1, embedding: [3, 4] },
        { index: 0, embedding: [1, 2] },
      ],
    });

    expect(
      await embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a', 'b'], fetchImpl: impl }),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('falls back to array order when only some entries carry an index', async () => {
    const { impl } = jsonFetch({ data: [{ index: 0, embedding: [1, 2] }, { embedding: [3, 4] }] });

    expect(
      await embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a', 'b'], fetchImpl: impl }),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('surfaces the HTTP failure', async () => {
    const { impl } = jsonFetch({}, 500);

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a'], fetchImpl: impl }),
    ).rejects.toThrow('HTTP 500');
  });

  it("surfaces the provider's own error message", async () => {
    const { impl } = jsonFetch({ error: { message: 'model not found' } });

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a'], fetchImpl: impl }),
    ).rejects.toThrow('model not found');
  });

  it('refuses a reply whose length disagrees with the request', async () => {
    // Positional pairing is the contract; a short answer would attach vectors to the wrong
    // chunks, so it is an error rather than a partial result.
    const { impl } = jsonFetch({ data: [{ embedding: [1, 2] }] });

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a', 'b'], fetchImpl: impl }),
    ).rejects.toThrow('returned 1 vectors for 2 inputs');
  });

  it('treats a 200 with no data array as a length mismatch', async () => {
    const { impl } = jsonFetch({});

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a'], fetchImpl: impl }),
    ).rejects.toThrow('0 vectors for 1 inputs');
  });

  it('refuses an empty vector rather than passing it on', async () => {
    const { impl } = jsonFetch({ data: [{ embedding: [] }] });

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a'], fetchImpl: impl }),
    ).rejects.toThrow('empty vector');
  });

  it('refuses an entry with no embedding at all', async () => {
    const { impl } = jsonFetch({ data: [{}] });

    await expect(
      embedViaOpenAi({ endpoint: 'http://llm.test', modelId: 'm', texts: ['a'], fetchImpl: impl }),
    ).rejects.toThrow('empty vector');
  });
});
