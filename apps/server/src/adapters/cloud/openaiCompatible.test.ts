import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudProvider } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * The base class six cloud providers extend.
 *
 * Its whole reason for existing is that `openai`, `deepseek`, `openrouter`, `cline`, `opencode` and
 * `together` are **one protocol with six names**, and the six hand-written copies had drifted: one
 * trimmed SSE payloads before parsing, another did not; one treated `[DONE]` as a return, another as
 * a break. So the suite pins the shared halves — the headers, the catalog filter, the reply
 * extraction — through a minimal concrete subclass, because a regression here lands on every provider
 * at once.
 */
class TestProvider extends OpenAICompatibleAdapter {
  readonly provider = 'openai' as CloudProvider;
  readonly name = 'Test Cloud';
}

/** A concrete subclass that narrows the catalog, to prove the hook is honoured. */
class NarrowProvider extends OpenAICompatibleAdapter {
  readonly provider = 'deepseek' as CloudProvider;
  readonly name = 'Narrow Cloud';
  protected override catalogFilter(id: string): boolean {
    return id.startsWith('chat-');
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stub `fetch` and capture every call. */
function stubFetch(
  handler: (url: string, init: RequestInit) => { ok?: boolean; status?: number; json?: unknown; text?: string },
) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const result = handler(url, init);
      return {
        ok: result.ok ?? true,
        status: result.status ?? 200,
        json: async () => result.json,
        text: async () => result.text ?? '',
      };
    }),
  );
  return calls;
}

describe('OpenAICompatibleAdapter', () => {
  it('strips a trailing slash so paths never double up', async () => {
    const calls = stubFetch(() => ({ json: { choices: [{ message: { content: 'hi' } }] } }));
    const adapter = new TestProvider('sk-key', 'https://api.test/');

    await adapter.chat('model', [{ id: 'm', role: 'user', content: 'hi', timestamp: new Date() }], {});

    expect(calls[0]?.url).toBe('https://api.test/chat/completions');
  });

  it('sends the bearer token on a POST and omits the JSON type on a GET', async () => {
    const calls = stubFetch((url) =>
      url.endsWith('/models') ? { json: { data: [] } } : { json: { choices: [{ message: { content: 'ok' } }] } },
    );
    const adapter = new TestProvider('sk-key', 'https://api.test');

    await adapter.validateConnection();
    await adapter.chat('model', [], {});

    const get = calls[0]?.init.headers as Record<string, string>;
    const post = calls[1]?.init.headers as Record<string, string>;
    expect(get).toEqual({ Authorization: 'Bearer sk-key' });
    expect(post).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer sk-key' });
  });

  it('reports a refused connection as false rather than throwing', async () => {
    stubFetch(() => ({ ok: false, status: 401 }));
    expect(await new TestProvider('bad', 'https://api.test').validateConnection()).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ENOTFOUND');
      }),
    );
    expect(await new TestProvider('bad', 'https://api.test').validateConnection()).toBe(false);
  });

  it('names the provider and the status when a call fails', async () => {
    stubFetch(() => ({ ok: false, status: 429, text: 'rate limited' }));

    await expect(new TestProvider('k', 'https://api.test').chat('m', [], {})).rejects.toThrow(
      'Test Cloud API error (429): rate limited',
    );
  });

  it('maps the catalog to text models, sorted, applying the filter hook', async () => {
    stubFetch(() => ({
      json: { data: [{ id: 'chat-b' }, { id: 'chat-a', name: 'Chat A' }, { id: 'embed-1' }] },
    }));

    const models = await new NarrowProvider('k', 'https://api.test').listModels();

    // The filter hook kept only `chat-*`; the sort is by id so a picker is stable.
    expect(models.map((model) => model.id)).toEqual(['chat-a', 'chat-b']);
    expect(models[0]).toMatchObject({ name: 'Chat A', provider: 'deepseek', modality: 'text' });
  });

  it('wraps a plain prompt as one user turn for complete()', async () => {
    const calls = stubFetch(() => ({ json: { choices: [{ message: { content: 'done' } }] } }));

    const reply = await new TestProvider('k', 'https://api.test').complete('m', 'summarise', {});

    expect(reply).toBe('done');
    const body = JSON.parse(String(calls[0]?.init.body)) as { messages: Array<{ role: string; content: string }> };
    expect(body.messages).toEqual([{ role: 'user', content: 'summarise' }]);
  });

  it('reports usage when the provider sends it, and stays silent when it does not', async () => {
    stubFetch(() => ({
      json: { choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } },
    }));
    const withUsage = vi.fn();
    await new TestProvider('k', 'https://api.test').chat('m', [], {}, undefined, withUsage);
    expect(withUsage).toHaveBeenCalledWith({ prompt: 5, completion: 2, total: 7 });

    stubFetch(() => ({ json: { choices: [{ message: { content: 'x' } }] } }));
    const withoutUsage = vi.fn();
    await new TestProvider('k', 'https://api.test').chat('m', [], {}, undefined, withoutUsage);
    // No frame, no claim: a provider that reports nothing must not produce a zero.
    expect(withoutUsage).not.toHaveBeenCalled();
  });

  it('answers a tool round on the same surface, and leaves an absent tool list absent', async () => {
    stubFetch(() => ({ json: { choices: [{ message: { content: 'plain reply' } }] } }));

    const round = await new TestProvider('k', 'https://api.test').chatCompleteRound(
      'm',
      [{ role: 'user', content: 'hi' }],
      {},
    );

    // The neutral contract: a `message` to feed back into the loop, and no invented calls.
    expect(round.message.content).toBe('plain reply');
    expect(round.message.toolCalls ?? []).toEqual([]);
    expect(round.usage).toBeUndefined();
  });

  it('translates a wire tool call into the neutral shape, keeping the id', async () => {
    stubFetch(() => ({
      json: {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'search', arguments: '{"q":"x"}' } }],
            },
          },
        ],
        usage: { prompt_tokens: 1, completion_tokens: 2 },
      },
    }));

    const round = await new TestProvider('k', 'https://api.test').chatCompleteRound(
      'm',
      [{ role: 'user', content: 'hi' }],
      {},
    );

    expect(round.message.toolCalls).toEqual([{ id: 'call-1', name: 'search', arguments: '{"q":"x"}' }]);
    // `content: null` is not the empty string: the turn has no prose, and the loop must not see "".
    expect(round.message.content).toBeUndefined();
    expect(round.usage).toMatchObject({ prompt: 1, completion: 2, total: 3 });
  });
});
