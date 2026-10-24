import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeepseekAdapter } from './deepseek.js';

/**
 * Tests for the Deepseek cloud adapter.
 *
 * It is the thin case of `OpenAICompatibleAdapter` — name, base URL, and nothing else — so
 * what is pinned is exactly what the base class supplies when a subclass overrides nothing:
 * the default catalog filter and display name, the trailing-slash trim, and the GET/POST
 * header split. The wire protocol itself (`/chat/completions`, the SSE loop) is pinned in
 * `../openaiChat` and `./openai.test.ts`; repeating it here would be a copy, not a test.
 *
 * Rewritten off `globalThis.fetch =` with duck-typed `{ ok: true }` doubles, which cannot
 * reach the error and no-body arms at all.
 */
const apiKey = 'deepseek-key';

/** A real JSON `Response`. */
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(response: Response | (() => Promise<Response>)) {
  fetchMock = vi.fn(typeof response === 'function' ? response : async () => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DeepseekAdapter', () => {
  it('identifies itself and defaults to the Deepseek base URL', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const adapter = new DeepseekAdapter(apiKey);

    expect(adapter.provider).toBe('deepseek');
    expect(adapter.name).toBe('Deepseek');
    expect(adapter.supportedModalities).toEqual(['text']);

    await adapter.chat('deepseek-chat', [{ id: 'u', role: 'user', content: 'hi', timestamp: new Date() }], {});

    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.deepseek.com/v1/chat/completions');
  });

  it('validates the key with a bare GET', async () => {
    const fetch = stubFetch(new Response(null, { status: 200 }));

    await expect(new DeepseekAdapter(apiKey).validateConnection()).resolves.toBe(true);

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/models');
    // A GET has no body, so it carries no Content-Type.
    expect(init.headers).toEqual({ Authorization: `Bearer ${apiKey}` });
  });

  it('reports a rejected key and an unreachable host as not connected', async () => {
    stubFetch(new Response('unauthorized', { status: 401 }));
    await expect(new DeepseekAdapter(apiKey).validateConnection()).resolves.toBe(false);

    stubFetch(async () => {
      throw new Error('ENOTFOUND');
    });
    await expect(new DeepseekAdapter(apiKey).validateConnection()).resolves.toBe(false);
  });

  it('posts a chat and returns the reply', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ds-response' } }] }));

    const out = await new DeepseekAdapter(apiKey).chat(
      'deepseek-chat',
      [{ id: 'u', role: 'user', content: 'hey', timestamp: new Date() }],
      { temperature: 0.2 },
    );

    expect(out).toBe('ds-response');
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: 'hey' }],
      temperature: 0.2,
    });
  });

  it('lists the catalog, using the id when the provider reports no name', async () => {
    stubFetch(
      jsonResponse({
        data: [{ id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', context_length: 64000 }, { id: 'deepseek-chat' }],
      }),
    );

    // Sorted by id, so the plain entry comes first.
    await expect(new DeepseekAdapter(apiKey).listModels()).resolves.toEqual([
      { id: 'deepseek-chat', name: 'deepseek-chat', provider: 'deepseek', modality: 'text' },
      {
        id: 'deepseek-reasoner',
        name: 'DeepSeek Reasoner',
        provider: 'deepseek',
        modality: 'text',
        contextLength: 64000,
      },
    ]);
  });

  it('drops a catalog entry with an empty id', async () => {
    // The default filter: an id of length 0 is not a model. Deepseek does not narrow
    // further, unlike OpenAI, whose list also carries embeddings and audio models.
    stubFetch(jsonResponse({ data: [{ id: '' }, { id: 'kept' }] }));

    await expect(new DeepseekAdapter(apiKey).listModels()).resolves.toEqual([
      { id: 'kept', name: 'kept', provider: 'deepseek', modality: 'text' },
    ]);
  });

  it('surfaces a catalog failure with its status', async () => {
    stubFetch(new Response('too many requests', { status: 429 }));

    await expect(new DeepseekAdapter(apiKey).listModels()).rejects.toThrow('Deepseek API error (429)');
  });

  it('trims a trailing slash off a custom base URL', async () => {
    const fetch = stubFetch(new Response(null, { status: 200 }));

    await new DeepseekAdapter(apiKey, 'https://proxy.test/v1/').validateConnection();

    // Not `…/v1//models`.
    expect(fetch.mock.calls[0]?.[0]).toBe('https://proxy.test/v1/models');
  });

  it('maps complete() to a single user message', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'completed' } }] }));

    await expect(new DeepseekAdapter(apiKey).complete('deepseek-chat', 'write a poem', {})).resolves.toBe('completed');

    const body = JSON.parse((fetch.mock.calls[0]?.[1] as RequestInit).body as string) as { messages: unknown[] };
    expect(body.messages).toEqual([{ role: 'user', content: 'write a poem' }]);
  });
});
