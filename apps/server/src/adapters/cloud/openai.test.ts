import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { OpenAIAdapter } from './openai.js';

describe('OpenAIAdapter', () => {
  const apiKey = 'test-openai-key';
  let fetchMock: any;

  beforeEach(() => {
    fetchMock = vi.fn();
    // @ts-expect-error -- deleting mocked fetch -- assigning test mock fetch to globalThis
    (globalThis as any).fetch = fetchMock;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-expect-error -- deleting mocked fetch
    delete (globalThis as any).fetch;
  });

  it('sends Bearer authorization header for validateConnection', async () => {
    fetchMock.mockResolvedValue({ ok: true });
    const adapter = new OpenAIAdapter(apiKey);
    const ok = await adapter.validateConnection();
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalled();
    const [_url, opts] = fetchMock.mock.calls[0];
    expect(typeof _url).toBe('string');
    expect(opts).toHaveProperty('headers');
    expect(opts.headers['Authorization'] || opts.headers.Authorization).toBe('Bearer ' + apiKey);
  });

  it('reports the usage block from a non-streaming reply', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 11, completion_tokens: 4, total_tokens: 15 },
      }),
    });

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    await new OpenAIAdapter(apiKey).chat(
      'gpt-test',
      [{ id: 'u1', role: 'user', content: 'hi' } as any],
      {},
      undefined,
      (usage) => reported.push(usage),
    );

    expect(reported).toEqual([{ prompt: 11, completion: 4, total: 15 }]);
  });

  it('asks for usage while streaming and reads the final usage frame', async () => {
    fetchMock.mockResolvedValue(
      streamResponse([
        'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    const text = await new OpenAIAdapter(apiKey).chat(
      'gpt-test',
      [{ id: 'u1', role: 'user', content: 'hi' } as any],
      {},
      () => {},
      (usage) => reported.push(usage),
    );

    expect(text).toBe('hi');
    expect(reported).toEqual([{ prompt: 5, completion: 2, total: 7 }]);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      stream_options?: { include_usage?: boolean };
    };
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('includes Bearer authorization and content-type on chat requests', async () => {
    // mock non-streaming response
    const fakeJson = { choices: [{ message: { content: 'hello' } }] };
    fetchMock.mockResolvedValue({ ok: true, json: async () => fakeJson });

    const adapter = new OpenAIAdapter(apiKey);
    const result = await adapter.chat(
      'gpt-test',
      [{ id: 'u1', role: 'user', content: 'hi' } as any],
      {},
      undefined as any,
    );
    expect(result).toBe('hello');

    expect(fetchMock).toHaveBeenCalled();
    const [_url, opts] = fetchMock.mock.calls[0];
    expect(_url).toContain('/chat/completions');
    expect(opts.method).toBe('POST');
    expect(opts.headers['Content-Type'] || opts.headers['content-type']).toBe('application/json');
    expect(opts.headers['Authorization'] || opts.headers.Authorization).toBe('Bearer ' + apiKey);
  });
});

/** A minimal streaming `Response` with an async reader over the given chunks. */
function streamResponse(parts: string[]) {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    ok: true,
    body: {
      getReader: () => ({
        read: async () =>
          index < parts.length
            ? { done: false, value: encoder.encode(parts[index++]) }
            : { done: true, value: undefined },
        releaseLock: () => {},
      }),
    },
  };
}
