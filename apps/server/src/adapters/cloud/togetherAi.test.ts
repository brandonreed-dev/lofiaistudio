import { afterEach, describe, expect, it, vi } from 'vitest';
import { TogetherAiAdapter } from './togetherAi.js';

/**
 * Together.ai — an OpenAI-compatible chat provider, added because the catalogue advertised it
 * while `createCloudAdapters` had no branch for it (a saved key produced no adapter at all).
 *
 * Only the identity and base URL are Together's; the protocol is the base class's, pinned in
 * `./openai.test.ts`.
 */
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(response: Response | (() => Response)) {
  fetchMock = vi.fn(async () => (typeof response === 'function' ? response() : response));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TogetherAiAdapter', () => {
  it('identifies itself and defaults to the Together base URL', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const adapter = new TogetherAiAdapter('tg-key');

    expect(adapter.provider).toBe('together-ai');
    expect(adapter.name).toBe('Together.ai');
    expect(adapter.supportedModalities).toEqual(['text']);

    const reply = await adapter.chat('meta-llama/Llama-3.3-70B-Instruct-Turbo', [], {});

    expect(reply).toBe('ok');
    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.together.xyz/v1/chat/completions');
  });

  it('trims a trailing slash from a stored base URL', async () => {
    const fetch = stubFetch(jsonResponse({ data: [] }));

    await new TogetherAiAdapter('tg-key', 'https://together.proxy.internal/v1/').listModels();

    expect(fetch.mock.calls[0]?.[0]).toBe('https://together.proxy.internal/v1/models');
  });
});
