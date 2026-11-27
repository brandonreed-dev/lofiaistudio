import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicAdapter } from './anthropic.js';

/**
 * Tests for the Anthropic cloud adapter.
 *
 * It was at 74% — `listModels`, `complete`, every error path and half the stream parser were
 * unreached, and the file was written in the old style: `globalThis.fetch = mock` with
 * duck-typed `{ ok: true }` objects that are not `Response`s. It is now `vi.stubGlobal` with
 * real response shapes (including a real `ReadableStream` for the SSE body), which is what
 * lets the error and no-body arms be exercised at all.
 *
 * Anthropic differs from the OpenAI-compatible providers in three ways worth pinning here:
 * its auth headers (`x-api-key` + `anthropic-version`), its system prompt handling (hoisted
 * out of `messages` into `body.system`), and its own SSE event names.
 */
const apiKey = 'anthropic-key';

/** A real JSON `Response`, as `fetch` would hand back. */
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** A real streaming `Response` over the given chunks (so `body.getReader()` is genuine). */
function streamResponse(parts: string[], status = 200) {
  const encoder = new TextEncoder();
  let index = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (index < parts.length) controller.enqueue(encoder.encode(parts[index++]));
        else controller.close();
      },
    }),
    { status },
  );
}

/** A user message in the shape `messagesFromRequest` builds. */
function userMessage(content = 'hi') {
  return { id: 'u', role: 'user' as const, content, timestamp: new Date() };
}

let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(response: Response | (() => Promise<Response>)) {
  fetchMock = vi.fn(typeof response === 'function' ? response : async () => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The body the adapter sent, parsed. */
function sentBody() {
  return JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AnthropicAdapter — connection and catalog', () => {
  it('validates the key with a ping to /messages', async () => {
    const fetch = stubFetch(jsonResponse({ content: [{ text: 'pong' }] }));

    await expect(new AnthropicAdapter(apiKey).validateConnection()).resolves.toBe(true);

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' });
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'claude-3-haiku-20240307', max_tokens: 10 });
  });

  it('reports a rejected key and a dead endpoint as not connected', async () => {
    stubFetch(new Response('invalid x-api-key', { status: 401 }));
    await expect(new AnthropicAdapter(apiKey).validateConnection()).resolves.toBe(false);

    stubFetch(async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    });
    await expect(new AnthropicAdapter(apiKey).validateConnection()).resolves.toBe(false);
  });

  it('lists the live catalog, naming each entry', async () => {
    const fetch = stubFetch(
      jsonResponse({
        data: [{ id: 'claude-sonnet-4', display_name: 'Claude Sonnet 4' }, { id: 'claude-haiku-4' }],
      }),
    );

    await expect(new AnthropicAdapter(apiKey).listModels()).resolves.toEqual([
      { id: 'claude-sonnet-4', name: 'Claude Sonnet 4', provider: 'anthropic', modality: 'text' },
      // No display name: the id stands in.
      { id: 'claude-haiku-4', name: 'claude-haiku-4', provider: 'anthropic', modality: 'text' },
    ]);

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/models?limit=100');
    expect(init.headers).toMatchObject({ 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' });
  });

  it('drops catalog entries with no usable id', async () => {
    stubFetch(jsonResponse({ data: [{ id: '' }, { display_name: 'Nameless' }, { id: 'kept' }] }));

    await expect(new AnthropicAdapter(apiKey).listModels()).resolves.toEqual([
      { id: 'kept', name: 'kept', provider: 'anthropic', modality: 'text' },
    ]);
  });

  it('answers an empty catalog when the payload has no data array', async () => {
    stubFetch(jsonResponse({}));

    await expect(new AnthropicAdapter(apiKey).listModels()).resolves.toEqual([]);
  });

  it('surfaces a catalog failure with its status', async () => {
    stubFetch(new Response('rate limited', { status: 429 }));

    await expect(new AnthropicAdapter(apiKey).listModels()).rejects.toThrow('Anthropic API error (429)');
  });

  it('honours a custom base URL', async () => {
    const fetch = stubFetch(jsonResponse({ data: [] }));

    await new AnthropicAdapter(apiKey, 'https://proxy.test/v1').listModels();

    expect((fetch.mock.calls[0]?.[0] as string).startsWith('https://proxy.test/v1/models')).toBe(true);
  });
});

describe('AnthropicAdapter — chat', () => {
  it('posts the defaults, hoists the system prompt, and maps the roles', async () => {
    stubFetch(jsonResponse({ content: [{ text: 'anthropic-text' }] }));

    const text = await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [
        { id: 's', role: 'system', content: 'be terse', timestamp: new Date() },
        { id: 's2', role: 'system', content: 'and kind', timestamp: new Date() },
        userMessage('hi'),
        { id: 'a', role: 'assistant', content: 'earlier', timestamp: new Date() },
      ],
      {},
    );

    expect(text).toBe('anthropic-text');

    const body = sentBody();
    // System messages are not messages to Anthropic: they are joined into `system`.
    expect(body).toMatchObject({
      model: 'claude-test',
      max_tokens: 2048,
      temperature: 0.7,
      top_p: 0.9,
      top_k: 40,
      stream: false,
      system: 'be terse\nand kind',
    });
    expect(body.messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'earlier' },
    ]);
  });

  it('sends the caller’s sampling parameters when given', async () => {
    stubFetch(jsonResponse({ content: [{ text: 'ok' }] }));

    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {
      maxTokens: 64,
      temperature: 0.1,
      topP: 0.2,
      topK: 5,
      stop: ['\n\n'],
    });

    expect(sentBody()).toMatchObject({
      max_tokens: 64,
      temperature: 0.1,
      top_p: 0.2,
      top_k: 5,
      stop_sequences: ['\n\n'],
    });
  });

  it('omits `system` when there is no system message', async () => {
    stubFetch(jsonResponse({ content: [{ text: 'ok' }] }));

    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {});

    expect(sentBody()).not.toHaveProperty('system');
  });

  it('returns an empty string when the reply carries no content', async () => {
    stubFetch(jsonResponse({}));

    await expect(new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {})).resolves.toBe('');
  });

  it('surfaces a chat failure with its status and body', async () => {
    stubFetch(new Response('overloaded_error', { status: 529 }));

    await expect(new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {})).rejects.toThrow(
      'Anthropic API error (529): overloaded_error',
    );
  });

  it('reports both token counts from a non-streaming reply', async () => {
    stubFetch(jsonResponse({ content: [{ text: 'hi' }], usage: { input_tokens: 8, output_tokens: 3 } }));
    const reported: unknown[] = [];

    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, undefined, (usage) =>
      reported.push(usage),
    );

    expect(reported).toEqual([{ prompt: 8, completion: 3, total: 11 }]);
  });

  it('reports the counts a reply did carry, and nothing when it carried none', async () => {
    stubFetch(jsonResponse({ content: [{ text: 'hi' }], usage: { input_tokens: 8 } }));
    const inputOnly: unknown[] = [];
    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, undefined, (usage) =>
      inputOnly.push(usage),
    );
    expect(inputOnly).toEqual([{ prompt: 8, total: 8 }]);

    stubFetch(jsonResponse({ content: [{ text: 'hi' }], usage: { output_tokens: 3 } }));
    const outputOnly: unknown[] = [];
    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, undefined, (usage) =>
      outputOnly.push(usage),
    );
    expect(outputOnly).toEqual([{ completion: 3, total: 3 }]);

    stubFetch(jsonResponse({ content: [{ text: 'hi' }] }));
    const none: unknown[] = [];
    await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, undefined, (usage) => none.push(usage));
    // No `usage` key at all: the adapter stays silent rather than reporting zeros.
    expect(none).toEqual([]);
  });

  it('translates a tool round into ContentBlocks and back', async () => {
    const fetch = stubFetch(
      jsonResponse({
        content: [
          { type: 'text', text: 'Checking.' },
          { type: 'tool_use', id: 't1', name: 'search', input: { q: 'notes' } },
        ],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    );

    const result = await new AnthropicAdapter(apiKey).chatCompleteRound(
      'claude-test',
      [
        { role: 'system', content: 'Be terse.' },
        { role: 'user', content: 'Find the notes.' },
        { role: 'assistant', content: '', toolCalls: [{ id: 't0', name: 'search', arguments: '{"q":"a"}' }] },
        { role: 'tool', toolCallId: 't0', name: 'search', content: 'first result' },
        { role: 'tool', toolCallId: 't0b', name: 'search', content: 'second result' },
      ],
      {},
      [{ type: 'function', function: { name: 'search', description: 'Search', parameters: { type: 'object' } } }],
    );

    const body = sentBody();
    expect(body.system).toBe('Be terse.');
    expect(body.messages).toEqual([
      { role: 'user', content: 'Find the notes.' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't0', name: 'search', input: { q: 'a' } }] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 't0', content: 'first result' },
          { type: 'tool_result', tool_use_id: 't0b', content: 'second result' },
        ],
      },
    ]);
    expect(body.tools).toEqual([{ name: 'search', description: 'Search', input_schema: { type: 'object' } }]);
    expect(result).toEqual({
      message: {
        role: 'assistant',
        content: 'Checking.',
        toolCalls: [{ id: 't1', name: 'search', arguments: '{"q":"notes"}' }],
      },
      usage: { prompt: 10, completion: 5, total: 15 },
    });
    expect((fetch.mock.calls[0]?.[1] as RequestInit).body).toContain('"stream":false');
  });

  it('attaches images to the last user message as image blocks', async () => {
    const fetch = stubFetch(
      jsonResponse({ content: [{ text: 'a cat' }], usage: { input_tokens: 5, output_tokens: 2 } }),
    );

    const reply = await new AnthropicAdapter(apiKey).chatWithImages('claude-test', [userMessage('What is this?')], {}, [
      { name: 'cat.png', dataUrl: 'data:image/png;base64,AA' },
    ]);

    expect(reply).toBe('a cat');
    const messages = sentBody().messages as Array<{ role: string; content: unknown }>;
    expect(messages[0]?.content).toEqual([
      { type: 'text', text: 'What is this?' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA' } },
    ]);
    expect((fetch.mock.calls[0]?.[1] as RequestInit).body).toContain('"stream":false');
  });

  it('wraps a completion as a single user message', async () => {
    const fetch = stubFetch(jsonResponse({ content: [{ text: 'completed' }] }));

    await expect(new AnthropicAdapter(apiKey).complete('claude-test', 'write a poem', {})).resolves.toBe('completed');

    expect((fetch.mock.calls[0]?.[1] as RequestInit).body).toContain('"content":"write a poem"');
    expect(sentBody().messages).toEqual([{ role: 'user', content: 'write a poem' }]);
  });
});

describe('AnthropicAdapter — streaming', () => {
  it('accumulates the text, forwards each token, and reads both counts from the events', async () => {
    const fetch = stubFetch(
      streamResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":9,"output_tokens":1}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"text":"he"}}\n\n',
        'data: {"type":"content_block_delta","delta":{"text":"y"}}\n\n',
        'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const tokens: string[] = [];
    const usage: unknown[] = [];
    const text = await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [userMessage()],
      {},
      (token) => tokens.push(token),
      (value) => usage.push(value),
    );

    expect(text).toBe('hey');
    expect(tokens).toEqual(['he', 'y']);
    // The later `message_delta` wins for the output count; the input count stands.
    expect(usage).toEqual([{ prompt: 9, completion: 4, total: 13 }]);
    // A token listener is what switches the request to streaming.
    expect(sentBody()).toMatchObject({ stream: true });
    expect((fetch.mock.calls[0]?.[1] as RequestInit).body).toContain('"stream":true');
  });

  it('reads content from a whole content block', async () => {
    stubFetch(
      streamResponse([
        'data: {"type":"content_block_start","content_block":{"text":"whole block"}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const tokens: string[] = [];
    const text = await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, (token) =>
      tokens.push(token),
    );

    expect(text).toBe('whole block');
    expect(tokens).toEqual(['whole block']);
  });

  it('skips an unparseable event and keeps reading', async () => {
    stubFetch(
      streamResponse([
        'data: not json at all\n\n',
        'data: {"type":"content_block_delta","delta":{"text":"survived"}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const tokens: string[] = [];
    const text = await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, (token) =>
      tokens.push(token),
    );

    expect(text).toBe('survived');
    expect(tokens).toEqual(['survived']);
  });

  it('reassembles an event split across two chunks', async () => {
    // The reader hands back arbitrary boundaries, so a JSON payload can be cut in half.
    stubFetch(
      streamResponse([
        'data: {"type":"content_block_delta","delta":{"text":"split',
        ' in two"}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const text = await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, () => {});

    expect(text).toBe('split in two');
  });

  it('ignores non-`data:` lines and events with no text', async () => {
    stubFetch(
      streamResponse([
        'event: ping\n\n',
        'data: {"type":"ping"}\n\n',
        'data: {"type":"content_block_delta","delta":{}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const tokens: string[] = [];
    const text = await new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, (token) =>
      tokens.push(token),
    );

    expect(text).toBe('');
    expect(tokens).toEqual([]);
  });

  it('reports usage and returns the text when the stream ends without [DONE]', async () => {
    stubFetch(
      streamResponse([
        'data: {"type":"message_start","message":{"usage":{"input_tokens":2}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"text":"cut off"}}\n\n',
      ]),
    );

    const usage: unknown[] = [];
    const text = await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [userMessage()],
      {},
      () => {},
      (value) => usage.push(value),
    );

    expect(text).toBe('cut off');
    expect(usage).toEqual([{ prompt: 2, total: 2 }]);
  });

  it('stays silent about usage when the stream reported none', async () => {
    stubFetch(
      streamResponse(['data: {"type":"content_block_delta","delta":{"text":"no counts"}}\n\n', 'data: [DONE]\n\n']),
    );

    const usage: unknown[] = [];
    const text = await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [userMessage()],
      {},
      () => {},
      (value) => usage.push(value),
    );

    expect(text).toBe('no counts');
    expect(usage).toEqual([]);
  });

  it('reports an output-only stream without inventing an input count', async () => {
    // No `message_start` event at all, so only the output count is ever known.
    stubFetch(
      streamResponse([
        'data: {"type":"content_block_delta","delta":{"text":"tail"}}\n\n',
        'data: {"type":"message_delta","usage":{"output_tokens":4}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const usage: unknown[] = [];
    await new AnthropicAdapter(apiKey).chat(
      'claude-test',
      [userMessage()],
      {},
      () => {},
      (value) => usage.push(value),
    );

    expect(usage).toEqual([{ completion: 4, total: 4 }]);
  });

  it('surfaces a streaming failure with its status and body', async () => {
    stubFetch(streamResponse(['upstream unavailable'], 503));

    await expect(new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, () => {})).rejects.toThrow(
      'Anthropic API error (503): upstream unavailable',
    );
  });

  it('refuses a stream with no body', async () => {
    stubFetch(new Response(null, { status: 200 }));

    await expect(new AnthropicAdapter(apiKey).chat('claude-test', [userMessage()], {}, () => {})).rejects.toThrow(
      'No response body',
    );
  });
});
