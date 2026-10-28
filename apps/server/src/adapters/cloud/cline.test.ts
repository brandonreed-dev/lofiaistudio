import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClineAdapter } from './cline.js';

/**
 * Cline's public API.
 *
 * It is OpenAI-compatible, so the protocol is the base class's. What is pinned here is Cline's
 * own two rules: the base URL, and the attribution headers it documents (`X-Title`,
 * `HTTP-Referer`) so Studio's requests are identifiable in an account's usage log.
 *
 * The catalogue filter is Cline-specific too: every model id is `vendor/model`, so an id
 * without a slash is not a model this endpoint can answer for.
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

function headersOf(call: number): Record<string, string> {
  return (fetchMock.mock.calls[call]?.[1]?.headers ?? {}) as Record<string, string>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ClineAdapter', () => {
  it('identifies itself and defaults to the Cline base URL', async () => {
    const fetch = stubFetch(jsonResponse({ choices: [{ message: { content: 'ok' } }] }));
    const adapter = new ClineAdapter('cline-key');

    expect(adapter.provider).toBe('cline');
    expect(adapter.name).toBe('Cline');
    expect(adapter.supportedModalities).toEqual(['text']);

    await adapter.chat('anthropic/claude-sonnet-4-6', [], {});

    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.cline.bot/api/v1/chat/completions');
  });

  it('sends the bearer token plus the documented attribution headers', async () => {
    stubFetch(jsonResponse({ data: [] }));

    await new ClineAdapter('cline-key').listModels();

    const headers = headersOf(0);
    expect(headers.Authorization).toBe('Bearer cline-key');
    expect(headers['X-Title']).toBe('LoFi AI Studio');
    expect(headers['HTTP-Referer']).toBe('https://lofiaistudio.com');
  });

  it('keeps only vendor-scoped model ids in the catalog', async () => {
    stubFetch(
      jsonResponse({
        data: [
          { id: 'anthropic/claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
          { id: 'internal-debug', name: 'Not a model id' },
        ],
      }),
    );

    const models = await new ClineAdapter('cline-key').listModels();

    expect(models.map((model) => model.id)).toEqual(['anthropic/claude-sonnet-4-6']);
    expect(models[0]?.provider).toBe('cline');
  });

  it('validates a key against /models', async () => {
    stubFetch(jsonResponse({ data: [] }));
    expect(await new ClineAdapter('cline-key').validateConnection()).toBe(true);

    stubFetch(new Response('unauthorized', { status: 401 }));
    expect(await new ClineAdapter('bad-key').validateConnection()).toBe(false);
  });

  it('names itself in an API error', async () => {
    stubFetch(new Response('payment required', { status: 402 }));

    await expect(new ClineAdapter('cline-key').chat('anthropic/claude-sonnet-4-6', [], {})).rejects.toThrow(
      /Cline API error \(402\)/,
    );
  });
});
