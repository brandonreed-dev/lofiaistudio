import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AnthropicAdapter } from './anthropic.js';

describe('AnthropicAdapter', () => {
  const apiKey = 'anthropic-key';
  let fetchMock: any;

  beforeEach(() => {
    fetchMock = vi.fn();
    // @ts-expect-error -- assigning/deleting mocked fetch
    (globalThis as any).fetch = fetchMock;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-expect-error -- assigning/deleting mocked fetch
    delete (globalThis as any).fetch;
  });

  it('sends x-api-key header for validateConnection', async () => {
    fetchMock.mockResolvedValue({ ok: true });
    const adapter = new AnthropicAdapter(apiKey);
    const ok = await adapter.validateConnection();
    expect(ok).toBe(true);
    const [_url, opts] = fetchMock.mock.calls[0];
    expect(opts.headers['x-api-key'] || opts.headers['X-Api-Key']).toBe(apiKey);
  });

  it('sends x-api-key for chat and returns content', async () => {
    const fakeJson = { content: [{ text: 'anthropic-text' }] };
    fetchMock.mockResolvedValue({ ok: true, json: async () => fakeJson });
    const adapter = new AnthropicAdapter(apiKey);
    const out = await adapter.chat(
      'claude-test',
      [{ id: 'u', role: 'user', content: 'hi' } as any],
      {},
      undefined as any,
    );
    expect(out).toBe('anthropic-text');
    const [_url, opts] = fetchMock.mock.calls[0];
    expect(_url).toContain('/messages');
    expect(opts.headers['x-api-key'] || opts.headers['X-Api-Key']).toBe(apiKey);
  });

  it('reports usage from a non-streaming reply', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        content: [{ text: 'anthropic-text' }],
        usage: { input_tokens: 8, output_tokens: 3 },
      }),
    });

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [{ id: 'u', role: 'user', content: 'hi' } as any],
      {},
      undefined,
      (usage) => reported.push(usage),
    );

    expect(reported).toEqual([{ prompt: 8, completion: 3, total: 11 }]);
  });

  it('reads input and output counts from the stream events', async () => {
    fetchMock.mockResolvedValue(
      streamResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":9,"output_tokens":1}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"text":"hey"}}\n\n',
        'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    const text = await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [{ id: 'u', role: 'user', content: 'hi' } as any],
      {},
      () => {},
      (usage) => reported.push(usage),
    );

    expect(text).toBe('hey');
    expect(reported).toEqual([{ prompt: 9, completion: 4, total: 13 }]);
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
