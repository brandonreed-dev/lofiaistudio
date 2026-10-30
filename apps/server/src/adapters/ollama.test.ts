import { afterEach, describe, expect, it, vi } from 'vitest';
import { OllamaAdapter } from './ollama.js';

/**
 * Tests for the Ollama adapter.
 *
 * It was at 3.2% — 362 uncovered lines, and no test file at all. Ollama streams
 * newline-delimited JSON over the global `fetch`, so a stubbed fetch and a real
 * `ReadableStream` body drive every path without an Ollama instance.
 */

const ENDPOINT = 'http://ollama.test';

/** A fetch response carrying `body` as JSON. */
function jsonResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/** A fetch response whose body streams `chunks`, as Ollama's JSONL stream does. */
function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  } as unknown as Response;
}

/** Installs a fetch stub whose behaviour is decided per request URL. */
function installFetch(route: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn((input: unknown, init?: RequestInit) => route(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Generation params as the adapter reads them. */
function params(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    repeatPenalty: 1.1,
    maxTokens: 128,
    seed: 5,
    stop: ['\n\n'],
    ...overrides,
  } as unknown as Parameters<OllamaAdapter['chat']>[2];
}

/** One `/api/tags` entry. */
function tag(name: string, overrides: Record<string, unknown> = {}) {
  return {
    name,
    modified_at: '2026-01-01T00:00:00.000Z',
    size: 4_000_000_000,
    digest: 'sha256:abc',
    details: {
      format: 'gguf',
      family: 'qwen2',
      parameter_size: '7B',
      quantization_level: 'Q4_K_M',
    },
    ...overrides,
  };
}

/**
 * The adapter's cached model list. `_models` is protected with no public reader, so
 * this reaches in deliberately — `getModels()` re-fetches and rebuilds the list, which
 * would hide whether `disconnect` actually cleared it.
 */
function cachedModels(adapter: OllamaAdapter): unknown[] {
  return (adapter as unknown as { _models: unknown[] })._models;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OllamaAdapter basics', () => {
  it('reports the modality it serves', () => {
    expect(new OllamaAdapter(ENDPOINT).getSupportedModalities()).toEqual(['text']);
  });

  it('connects when Ollama answers and loads its models', async () => {
    installFetch(() => jsonResponse({ models: [tag('qwen2.5:7b')] }));

    const adapter = new OllamaAdapter(ENDPOINT);
    expect(await adapter.connect()).toBe(true);
    expect(await adapter.getModels()).toHaveLength(1);
  });

  it('reports a failed connect when Ollama answers with an error', async () => {
    installFetch(() => jsonResponse({}, 500));

    const adapter = new OllamaAdapter(ENDPOINT);
    expect(await adapter.connect()).toBe(false);
    // The models endpoint is still queried, so `_models` ends up empty either way.
    expect(await adapter.getModels()).toEqual([]);
  });

  it('reports a failed connect when Ollama is not reachable at all', async () => {
    installFetch(() => Promise.reject(new Error('ECONNREFUSED')));

    expect(await new OllamaAdapter(ENDPOINT).connect()).toBe(false);
  });

  it('forgets its models on disconnect', async () => {
    installFetch(() => jsonResponse({ models: [tag('qwen2.5:7b')] }));

    const adapter = new OllamaAdapter(ENDPOINT);
    await adapter.connect();
    expect(cachedModels(adapter)).toHaveLength(1);

    await adapter.disconnect();

    expect(cachedModels(adapter)).toEqual([]);
  });

  it('reports its status with the endpoint and models', async () => {
    installFetch(() => jsonResponse({ models: [tag('qwen2.5:7b')] }));

    const adapter = new OllamaAdapter(ENDPOINT);
    await adapter.connect();

    expect(await adapter.getStatus()).toMatchObject({
      type: 'ollama',
      connected: true,
      endpoint: ENDPOINT,
    });
  });
});

describe('OllamaAdapter chat', () => {
  const MESSAGES = [{ id: 'm1', role: 'user', content: 'Hello', timestamp: new Date() }] as unknown as Parameters<
    OllamaAdapter['chat']
  >[1];

  it('returns the assistant message in non-streaming mode', async () => {
    installFetch(() =>
      jsonResponse({
        model: 'qwen2.5:7b',
        created_at: '',
        message: { role: 'assistant', content: 'Hi there' },
        done: true,
      }),
    );

    const reply = await new OllamaAdapter(ENDPOINT).chat('qwen2.5:7b', MESSAGES, params());

    expect(reply).toBe('Hi there');
  });

  it("sends the generation params under Ollama's snake_case option names", async () => {
    const fetchMock = installFetch(() =>
      jsonResponse({ model: 'qwen2.5:7b', created_at: '', message: { role: 'assistant', content: 'ok' }, done: true }),
    );

    await new OllamaAdapter(ENDPOINT).chat('qwen2.5:7b', MESSAGES, params());

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      stream: boolean;
      options: Record<string, unknown>;
    };
    expect(body.stream).toBe(false);
    expect(body.options).toEqual({
      temperature: 0.7,
      top_p: 0.9,
      top_k: 40,
      repeat_penalty: 1.1,
      num_predict: 128,
      seed: 5,
      stop: ['\n\n'],
    });
  });

  it('omits option keys the caller did not set', async () => {
    // `defined` keeps the key out entirely, so Ollama applies its own defaults
    // rather than receiving an explicit `undefined`.
    const fetchMock = installFetch(() =>
      jsonResponse({ model: 'm', created_at: '', message: { role: 'assistant', content: 'ok' }, done: true }),
    );

    await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params({ temperature: undefined, seed: undefined }));

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { options: Record<string, unknown> };
    expect(body.options).not.toHaveProperty('temperature');
    expect(body.options).not.toHaveProperty('seed');
    expect(body.options).toHaveProperty('top_p');
  });

  it('returns an empty string when the reply carries no message', async () => {
    installFetch(() => jsonResponse({ model: 'm', created_at: '', done: true }));

    expect(await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params())).toBe('');
  });

  it('surfaces the HTTP failure from a non-streaming chat', async () => {
    installFetch(() => jsonResponse({}, 500, 'Internal Server Error'));

    await expect(new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params())).rejects.toThrow(
      'HTTP 500: Internal Server Error',
    );
  });

  it('streams chat tokens and accumulates the full reply', async () => {
    installFetch(() =>
      streamResponse([
        '{"message":{"role":"assistant","content":"Hel"}}\n',
        '{"message":{"role":"assistant","content":"lo"}}\n',
        '{"done":true}\n',
      ]),
    );
    const tokens: string[] = [];

    const reply = await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), (t) => tokens.push(t));

    expect(reply).toBe('Hello');
    expect(tokens).toEqual(['Hel', 'lo']);
  });

  it('reassembles a JSON object split across two chunks', async () => {
    // Ollama's JSONL has no framing of its own, so an object can straddle a chunk
    // boundary. The shared line reader keeps the partial line.
    installFetch(() => streamResponse(['{"message":{"content":"a', 'b"}}\n{"done":true}\n']));

    expect(await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), () => {})).toBe('ab');
  });

  it('skips blank lines and unparseable JSON rather than aborting the stream', async () => {
    installFetch(() => streamResponse(['\n', 'not json\n', '{"message":{"content":"kept"}}\n', '{"done":true}\n']));

    expect(await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), () => {})).toBe('kept');
  });

  it('reports the token counts from a non-streaming reply', async () => {
    installFetch(() =>
      jsonResponse({
        model: 'm',
        created_at: '',
        message: { role: 'assistant', content: 'Hi' },
        done: true,
        prompt_eval_count: 12,
        eval_count: 7,
      }),
    );
    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];

    await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), undefined, (usage) => reported.push(usage));

    expect(reported).toEqual([{ prompt: 12, completion: 7, total: 19 }]);
  });

  it('reports the counts Ollama sends on the final streaming line', async () => {
    installFetch(() =>
      streamResponse([
        '{"message":{"role":"assistant","content":"Hel"}}\n',
        '{"message":{"role":"assistant","content":"lo"}}\n',
        '{"done":true,"prompt_eval_count":20,"eval_count":3}\n',
      ]),
    );
    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];

    await new OllamaAdapter(ENDPOINT).chat(
      'm',
      MESSAGES,
      params(),
      () => {},
      (usage) => reported.push(usage),
    );

    expect(reported).toEqual([{ prompt: 20, completion: 3, total: 23 }]);
  });

  it('reports nothing when Ollama omits the counts', async () => {
    installFetch(() =>
      jsonResponse({ model: 'm', created_at: '', message: { role: 'assistant', content: 'Hi' }, done: true }),
    );
    const reported: unknown[] = [];

    await new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), undefined, (usage) => reported.push(usage));

    expect(reported).toEqual([]);
  });

  it('surfaces the HTTP failure from a streaming chat', async () => {
    installFetch(() => streamResponse([], 503));

    await expect(new OllamaAdapter(ENDPOINT).chat('m', MESSAGES, params(), () => {})).rejects.toThrow('HTTP 503');
  });
});

describe('OllamaAdapter completion', () => {
  it('returns the completion text in non-streaming mode', async () => {
    installFetch(() => jsonResponse({ model: 'm', created_at: '', response: 'Once upon', done: true }));

    expect(await new OllamaAdapter(ENDPOINT).complete('m', 'Tell me a story', params())).toBe('Once upon');
  });

  it('returns an empty string when the completion is missing', async () => {
    installFetch(() => jsonResponse({ model: 'm', created_at: '', done: true }));

    expect(await new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params())).toBe('');
  });

  it('surfaces the HTTP failure from a non-streaming completion', async () => {
    installFetch(() => jsonResponse({}, 404, 'Not Found'));

    await expect(new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params())).rejects.toThrow('HTTP 404: Not Found');
  });

  it('streams completion tokens and accumulates the full text', async () => {
    installFetch(() => streamResponse(['{"response":"Once"}\n', '{"response":" upon"}\n', '{"done":true}\n']));
    const tokens: string[] = [];

    const text = await new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params(), (t) => tokens.push(t));

    expect(text).toBe('Once upon');
    expect(tokens).toEqual(['Once', ' upon']);
  });

  it('surfaces the HTTP failure from a streaming completion', async () => {
    installFetch(() => streamResponse([], 500));

    await expect(new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params(), () => {})).rejects.toThrow('HTTP 500');
  });
});

describe('OllamaAdapter tool-calling round', () => {
  it('answers in the neutral contract, translating the wire’s tool_calls', async () => {
    installFetch(() =>
      jsonResponse({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: 'call-1', function: { name: 'search', arguments: '{"q":"x"}' } }],
        },
      }),
    );

    const { message } = await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'user', content: 'go' }],
      params(),
    );

    // The loop reads `toolCalls`; `tool_calls` is Ollama's spelling and stops at the adapter.
    expect(message.toolCalls).toEqual([{ id: 'call-1', name: 'search', arguments: '{"q":"x"}' }]);
    expect(message).not.toHaveProperty('tool_calls');
  });

  it('passes tools through, and omits the key when there are none', async () => {
    const fetchMock = installFetch(() => jsonResponse({ message: { role: 'assistant', content: 'ok' } }));
    const adapter = new OllamaAdapter(ENDPOINT);

    await adapter.chatCompleteRound('m', [{ role: 'user', content: 'go' }], params(), [{ type: 'function' }]);
    const withTools = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(withTools.tools).toEqual([{ type: 'function' }]);

    // An empty tool list must not send `tools: []` -- Ollama rejects it.
    await adapter.chatCompleteRound('m', [{ role: 'user', content: 'go' }], params(), []);
    const withoutTools = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as Record<string, unknown>;
    expect(withoutTools).not.toHaveProperty('tools');
  });

  it('carries the abort signal to fetch when a caller supplies one', async () => {
    const fetchMock = installFetch(() => jsonResponse({ message: { role: 'assistant', content: 'ok' } }));
    const controller = new AbortController();

    await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'user', content: 'go' }],
      params(),
      undefined,
      controller.signal,
    );
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);

    // No signal means no `signal` key, rather than an undefined one.
    await new OllamaAdapter(ENDPOINT).chatCompleteRound('m', [{ role: 'user', content: 'go' }], params());
    expect(fetchMock.mock.calls[1]?.[1]).not.toHaveProperty('signal');
  });

  it('translates the neutral tool turns back to Ollama’s wire spelling', async () => {
    // Assistant turns carrying tool calls and tool results carrying a name have to survive the
    // rebuild, or the model loses the conversation's structure. The adapter is the only place that
    // knows the wire names.
    const fetchMock = installFetch(() => jsonResponse({ message: { role: 'assistant', content: 'ok' } }));

    await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [
        // A tool-call turn carries no content at all, so the key is left out rather
        // than sent as an empty string.
        { role: 'assistant', toolCalls: [{ name: 'search', arguments: '{"q":"x"}' }] },
        { role: 'tool', name: 'search', content: 'result' },
        { role: 'user', content: 'next' },
      ],
      params(),
    );

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(body.messages[0]).toHaveProperty('tool_calls');
    expect(body.messages[0]).not.toHaveProperty('toolCalls');
    expect(body.messages[0]).not.toHaveProperty('content');
    expect(body.messages[1]).toMatchObject({ role: 'tool', tool_name: 'search', content: 'result' });
    expect(body.messages[2]).toEqual({ role: 'user', content: 'next' });
  });

  it('carries token counts out of a non-streaming round', async () => {
    installFetch(() =>
      jsonResponse({ message: { role: 'assistant', content: 'ok' }, prompt_eval_count: 12, eval_count: 4 }),
    );

    const { usage } = await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'user', content: 'go' }],
      params(),
    );

    expect(usage).toEqual({ prompt: 12, completion: 4, total: 16 });
  });

  it('drops the fields the neutral shape leaves out, and defaults absent arguments', async () => {
    // Ollama omits `content` and `arguments` on some tool-call turns. Both have to survive as
    // something the loop can use — an empty argument object is the one that matters, because parsing
    // `undefined` would throw inside the dispatch.
    installFetch(() =>
      jsonResponse({ message: { role: 'assistant', tool_calls: [{ function: { name: 'search' } }] } }),
    );

    const { message } = await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'user', content: 'go' }],
      params(),
    );

    expect(message.content).toBeUndefined();
    expect(message.toolCalls?.[0]?.arguments).toBe('{}');
    // No id came back, so none is invented.
    expect(message.toolCalls?.[0]).not.toHaveProperty('id');
  });

  it('reads a tool-role reply’s name, and defaults a missing role to assistant', async () => {
    installFetch(() => jsonResponse({ message: { tool_name: 'search', content: 'result' } }));

    const { message } = await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'user', content: 'go' }],
      params(),
    );

    expect(message).toEqual({ role: 'assistant', content: 'result', name: 'search' });
  });

  it('carries a call id both ways', async () => {
    const fetchMock = installFetch(() =>
      jsonResponse({ message: { role: 'assistant', tool_calls: [{ id: 'call-7', function: { name: 'search' } }] } }),
    );

    const { message } = await new OllamaAdapter(ENDPOINT).chatCompleteRound(
      'm',
      [{ role: 'assistant', toolCalls: [{ id: 'call-7', name: 'search', arguments: '{}' }] }],
      params(),
    );

    expect(message.toolCalls?.[0]?.id).toBe('call-7');
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      messages: Array<{ tool_calls?: Array<{ id?: string }> }>;
    };
    expect(body.messages[0]?.tool_calls?.[0]?.id).toBe('call-7');
  });

  it('includes the response body in the error, since Ollama explains refusals there', async () => {
    installFetch(() => jsonResponse({ error: 'model not found' }, 404));

    await expect(
      new OllamaAdapter(ENDPOINT).chatCompleteRound('m', [{ role: 'user', content: 'go' }], params()),
    ).rejects.toThrow('model not found');
  });

  it('reports a round that came back without a message', async () => {
    installFetch(() => jsonResponse({ done: true }));

    await expect(
      new OllamaAdapter(ENDPOINT).chatCompleteRound('m', [{ role: 'user', content: 'go' }], params()),
    ).rejects.toThrow('Ollama returned no message');
  });
});

describe('OllamaAdapter load and unload', () => {
  it('reports whether the pull and unload calls succeeded', async () => {
    const fetchMock = installFetch(() => jsonResponse({ status: 'success' }));
    const adapter = new OllamaAdapter(ENDPOINT);

    expect(await adapter.loadModel('qwen2.5:7b')).toBe(true);
    expect(await adapter.unloadModel('qwen2.5:7b')).toBe(true);

    // Loading is a `pull` with streaming off, so the call returns when it is done.
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${ENDPOINT}/api/pull`);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ name: 'qwen2.5:7b', stream: false });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(`${ENDPOINT}/api/unload`);
  });

  it('reports false when Ollama refuses the call', async () => {
    installFetch(() => jsonResponse({}, 400));
    const adapter = new OllamaAdapter(ENDPOINT);

    expect(await adapter.loadModel('missing')).toBe(false);
    expect(await adapter.unloadModel('missing')).toBe(false);
  });

  it('reports false when Ollama is not reachable at all', async () => {
    installFetch(() => Promise.reject(new Error('ECONNREFUSED')));
    const adapter = new OllamaAdapter(ENDPOINT);

    // A pull is a long-running request that can fail on the network; that is not an
    // exception, it is a `false` the caller acts on.
    expect(await adapter.loadModel('qwen2.5:7b')).toBe(false);
    expect(await adapter.unloadModel('qwen2.5:7b')).toBe(false);
  });
});

describe('OllamaAdapter embeddings', () => {
  it('returns one vector per input, in request order', async () => {
    const fetchMock = installFetch(() =>
      jsonResponse({
        model: 'nomic-embed-text',
        embeddings: [
          [1, 2],
          [3, 4],
        ],
      }),
    );

    const vectors = await new OllamaAdapter(ENDPOINT).embedTexts('nomic-embed-text', ['a', 'b']);

    // Positional pairing is the contract the vector indexer relies on: vector[i]
    // belongs to texts[i].
    expect(vectors).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${ENDPOINT}/api/embed`);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      model: 'nomic-embed-text',
      input: ['a', 'b'],
    });
  });

  it('makes no request for an empty input list', async () => {
    const fetchMock = installFetch(() => jsonResponse({ embeddings: [] }));

    expect(await new OllamaAdapter(ENDPOINT).embedTexts('m', [])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces the HTTP failure', async () => {
    installFetch(() => jsonResponse({}, 404, 'Not Found'));

    await expect(new OllamaAdapter(ENDPOINT).embedTexts('m', ['a'])).rejects.toThrow('HTTP 404: Not Found');
  });

  it("surfaces Ollama's own refusal message", async () => {
    installFetch(() => jsonResponse({ error: 'model "m" not found, try pulling it first' }));

    await expect(new OllamaAdapter(ENDPOINT).embedTexts('m', ['a'])).rejects.toThrow('not found');
  });

  it('refuses a reply whose length disagrees with the request', async () => {
    // A short answer would attach embeddings to the wrong chunks, so it is an error
    // rather than a partial result the indexer would mis-pair silently.
    installFetch(() => jsonResponse({ embeddings: [[1, 2]] }));

    await expect(new OllamaAdapter(ENDPOINT).embedTexts('m', ['a', 'b'])).rejects.toThrow(
      'Ollama returned 1 embeddings for 2 inputs',
    );
  });

  it('treats a reply with no embeddings array as a length mismatch', async () => {
    installFetch(() => jsonResponse({ model: 'm' }));

    await expect(new OllamaAdapter(ENDPOINT).embedTexts('m', ['a'])).rejects.toThrow('0 embeddings for 1 inputs');
  });

  it('carries the abort signal to fetch', async () => {
    const fetchMock = installFetch(() => jsonResponse({ embeddings: [[1]] }));
    const controller = new AbortController();

    await new OllamaAdapter(ENDPOINT).embedTexts('m', ['a'], controller.signal);

    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });
});

describe('OllamaAdapter completion usage', () => {
  it('reports the token counts from a non-streaming completion', async () => {
    installFetch(() =>
      jsonResponse({
        model: 'm',
        created_at: '',
        response: 'Once upon',
        done: true,
        prompt_eval_count: 7,
        eval_count: 11,
      }),
    );
    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];

    await new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params(), undefined, (usage) => reported.push(usage));

    expect(reported).toEqual([{ prompt: 7, completion: 11, total: 18 }]);
  });

  it('reports the counts Ollama sends on the final streaming line', async () => {
    installFetch(() =>
      streamResponse([
        '{"response":"Once"}\n',
        '{"response":" upon","done":true,"prompt_eval_count":3,"eval_count":5}\n',
      ]),
    );
    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];

    await new OllamaAdapter(ENDPOINT).complete(
      'm',
      'prompt',
      params(),
      () => {},
      (usage) => reported.push(usage),
    );

    expect(reported).toEqual([{ prompt: 3, completion: 5, total: 8 }]);
  });

  it('reports a one-sided count without inventing the other half', async () => {
    // Ollama can answer with only one of the two counters (a cached prompt reports
    // no `prompt_eval_count`). The absent half must stay absent rather than being
    // filled in with a zero that reads like a measurement.
    installFetch(() => jsonResponse({ response: 'x', done: true, eval_count: 5 }));
    const completionOnly: Array<Record<string, number>> = [];

    await new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params(), undefined, (usage) =>
      completionOnly.push(usage),
    );

    expect(completionOnly).toEqual([{ completion: 5, total: 5 }]);

    installFetch(() => jsonResponse({ response: 'x', done: true, prompt_eval_count: 4 }));
    const promptOnly: Array<Record<string, number>> = [];

    await new OllamaAdapter(ENDPOINT).complete('m', 'prompt', params(), undefined, (usage) => promptOnly.push(usage));

    expect(promptOnly).toEqual([{ prompt: 4, total: 4 }]);
  });
});
