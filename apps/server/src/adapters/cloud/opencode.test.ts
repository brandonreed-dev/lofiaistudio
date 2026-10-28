import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenCodeAdapter } from './opencode.js';

/**
 * OpenCode — Console and Go.
 *
 * Both are the same OpenAI-compatible gateway, so the wire protocol is the base class's (pinned
 * in `./openai.test.ts`). What belongs here is what the two plans disagree about: the provider
 * id and display name, the default base URL, and the two headers Go asks clients to send —
 * a non-SDK `User-Agent` and a stable `x-opencode-session`.
 *
 * The session id is stable per adapter, not per conversation: `CloudAdapter.chat` has no
 * conversation id to key on. That limitation is asserted rather than left to be discovered.
 */
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let fetchMock: ReturnType<typeof vi.fn>;

/** Each call gets a fresh `Response`: a body can only be read once. */
function stubFetch(response: Response | (() => Response)) {
  fetchMock = vi.fn(async () => (typeof response === 'function' ? response() : response));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The headers of the nth call, as a plain object. */
function headersOf(call: number): Record<string, string> {
  return (fetchMock.mock.calls[call]?.[1]?.headers ?? {}) as Record<string, string>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('OpenCodeAdapter', () => {
  it('defaults Console to the openai-compatible base URL and its own identity', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const adapter = new OpenCodeAdapter('console', 'oc-key');

    expect(adapter.provider).toBe('opencode');
    expect(adapter.name).toBe('OpenCode Console');
    expect(adapter.supportedModalities).toEqual(['text']);

    await adapter.chat('gpt-5.5', [], {});

    expect(fetch.mock.calls[0]?.[0]).toBe('https://opencode.ai/inference/openai/v1/chat/completions');
  });

  it('defaults Go to its own base URL and provider id', async () => {
    const fetch = stubFetch(jsonResponse({ data: [] }));
    const adapter = new OpenCodeAdapter('go', 'go-key');

    expect(adapter.provider).toBe('opencode-go');
    expect(adapter.name).toBe('OpenCode Go');

    await adapter.listModels();

    expect(fetch.mock.calls[0]?.[0]).toBe('https://opencode.ai/inference/go/v1/models');
  });

  it('identifies itself and sends a session id on every request, GET included', async () => {
    stubFetch(jsonResponse({ data: [] }));
    const adapter = new OpenCodeAdapter('go', 'go-key');

    await adapter.listModels();

    const headers = headersOf(0);
    expect(headers['User-Agent']).toBe('lofiaistudio/0.2.0');
    expect(headers['x-opencode-session']).toMatch(/^[0-9a-f-]{36}$/);
    expect(headers.Authorization).toBe('Bearer go-key');
    // A GET has no body to describe.
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('keeps the session id stable across requests from one adapter', async () => {
    stubFetch(() => jsonResponse({ data: [] }));
    const adapter = new OpenCodeAdapter('go', 'go-key');

    await adapter.listModels();
    await adapter.listModels();

    expect(headersOf(0)['x-opencode-session']).toBe(headersOf(1)['x-opencode-session']);
  });

  it('gives each adapter its own session id', async () => {
    stubFetch(() => jsonResponse({ data: [] }));

    await new OpenCodeAdapter('go', 'go-key').listModels();
    const first = headersOf(0)['x-opencode-session'];
    await new OpenCodeAdapter('go', 'go-key').listModels();

    expect(headersOf(1)['x-opencode-session']).not.toBe(first);
  });

  it('honours a stored base URL over the plan default', async () => {
    const fetch = stubFetch(jsonResponse({ data: [] }));
    const adapter = new OpenCodeAdapter('console', 'oc-key', 'https://proxy.internal/opencode/');

    await adapter.listModels();

    // Trailing slash trimmed by the base class, so paths do not double up.
    expect(fetch.mock.calls[0]?.[0]).toBe('https://proxy.internal/opencode/models');
  });

  it('reports the plan in error messages, so a 401 names the right key', async () => {
    stubFetch(new Response('nope', { status: 401 }));
    const adapter = new OpenCodeAdapter('go', 'go-key');

    await expect(adapter.chat('kimi-k3', [], {})).rejects.toThrow(/OpenCode Go API error \(401\)/);
  });
});
