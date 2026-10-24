import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenRouterAdapter } from './openrouter.js';

/**
 * Tests for the OpenRouter cloud adapter.
 *
 * OpenRouter is the one subclass of `OpenAICompatibleAdapter` that overrides something other
 * than identity: it adds attribution headers, and its catalog reports display names and
 * context lengths. Both are pinned here, along with the fact that the attribution rides on
 * the GET as well as the POST — OpenRouter asks to be identified on every call.
 *
 * Rewritten off duck-typed `{ ok: true }` doubles so the failure arms are reachable.
 */
const apiKey = 'or-test-key';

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

describe('OpenRouterAdapter', () => {
  it('identifies itself and defaults to the OpenRouter base URL', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const adapter = new OpenRouterAdapter(apiKey);

    expect(adapter.provider).toBe('openrouter');
    expect(adapter.name).toBe('OpenRouter');
    expect(adapter.supportedModalities).toEqual(['text']);

    await adapter.chat('openai/gpt-4o-mini', [{ id: 'u', role: 'user', content: 'hi', timestamp: new Date() }], {});

    expect(fetch.mock.calls[0]?.[0]).toBe('https://openrouter.ai/api/v1/chat/completions');
  });

  it('identifies itself on the validation GET too', async () => {
    const fetch = stubFetch(new Response(null, { status: 200 }));

    await expect(new OpenRouterAdapter(apiKey).validateConnection()).resolves.toBe(true);

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/models');
    expect(init.headers).toEqual({
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://lofiaistudio.com',
      'X-Title': 'LoFi AI Studio',
    });
  });

  it('reports a rejected key as not connected', async () => {
    stubFetch(new Response('bad key', { status: 401 }));

    await expect(new OpenRouterAdapter(apiKey).validateConnection()).resolves.toBe(false);
  });

  it('posts a chat with the attribution headers and returns the reply', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'hello from openrouter' } }] }));

    const out = await new OpenRouterAdapter(apiKey).chat(
      'openai/gpt-4o-mini',
      [{ id: 'u', role: 'user', content: 'hi', timestamp: new Date() }],
      {},
    );

    expect(out).toBe('hello from openrouter');
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://lofiaistudio.com',
      'X-Title': 'LoFi AI Studio',
    });
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'openai/gpt-4o-mini' });
  });

  it('maps complete() to a single user message', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'prompted!' } }] }));

    await expect(new OpenRouterAdapter(apiKey).complete('meta-llama/llama-3.1', 'make it snappy', {})).resolves.toBe(
      'prompted!',
    );

    const body = JSON.parse((fetch.mock.calls[0]?.[1] as RequestInit).body as string) as { messages: unknown[] };
    expect(body.messages).toEqual([{ role: 'user', content: 'make it snappy' }]);
  });

  it('lists the catalog with display names and context lengths', async () => {
    stubFetch(
      jsonResponse({
        data: [
          { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', context_length: 200000 },
          { id: 'meta-llama/llama-3.1' },
        ],
      }),
    );

    await expect(new OpenRouterAdapter(apiKey).listModels()).resolves.toEqual([
      {
        id: 'anthropic/claude-3.5-sonnet',
        name: 'Claude 3.5 Sonnet',
        provider: 'openrouter',
        modality: 'text',
        contextLength: 200000,
      },
      { id: 'meta-llama/llama-3.1', name: 'meta-llama/llama-3.1', provider: 'openrouter', modality: 'text' },
    ]);
  });

  it('surfaces API errors with status and body', async () => {
    stubFetch(new Response('bad key', { status: 401 }));

    await expect(new OpenRouterAdapter(apiKey).chat('x', [], {})).rejects.toThrow(
      'OpenRouter API error (401): bad key',
    );
  });

  it('surfaces a catalog failure with its status alone', async () => {
    stubFetch(new Response('nope', { status: 503 }));

    await expect(new OpenRouterAdapter(apiKey).listModels()).rejects.toThrow('OpenRouter API error (503)');
  });
});
