import { describe, it, expect, vi } from 'vitest';
import { OpenRouterAdapter } from './openrouter.js';

describe('OpenRouterAdapter', () => {
  const apiKey = 'or-test-key';

  it('sends an Authorization header on validateConnection', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenRouterAdapter(apiKey);
    const ok = await adapter.validateConnection();
    expect(ok).toBe(true);
    const [_url, opts] = fetchMock.mock.calls[0];
    expect(opts.headers.Authorization).toBe(`Bearer ${apiKey}`);
  });

  it('posts chat messages to the OpenRouter completions endpoint', async () => {
    const fakeJson = { choices: [{ message: { content: 'hello from openrouter' } }] };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => fakeJson });
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenRouterAdapter(apiKey);
    const out = await adapter.chat(
      'openai/gpt-4o-mini',
      [{ id: 'u', role: 'user', content: 'hi' }],
      {},
      undefined as any,
    );
    expect(out).toBe('hello from openrouter');
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(opts.body);
    expect(body.model).toBe('openai/gpt-4o-mini');
    expect(opts.headers['HTTP-Referer']).toBe('https://lofiaistudio.com');
    vi.unstubAllGlobals();
  });

  it('maps complete() to a single user message', async () => {
    const fakeJson = { choices: [{ message: { content: 'prompted!' } }] };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => fakeJson });
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenRouterAdapter(apiKey);
    const out = await adapter.complete('meta-llama/llama-3.1', 'make it snappy', {}, undefined as any);
    expect(out).toBe('prompted!');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages).toEqual([{ role: 'user', content: 'make it snappy' }]);
    vi.unstubAllGlobals();
  });

  it('surfaces API errors with status and body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'bad key',
    });
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenRouterAdapter(apiKey);
    await expect(adapter.chat('x', [], {})).rejects.toThrow('OpenRouter API error (401): bad key');
    vi.unstubAllGlobals();
  });
});
