import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';

/**
 * The generic OpenAI-compatible runtime adapter.
 *
 * It exists so the Servers panel's "Add server" can point Studio at LM Studio,
 * `llama.cpp --server` or vLLM, which Studio has no dedicated adapter for. Two properties
 * carry the design: an unconfigured adapter makes **no network call at all**, and a model's
 * status is never `loaded` (the server reports availability, not residency).
 */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function userMessage(content: string): ChatMessage {
  return { id: 'm1', role: 'user', content, timestamp: new Date() };
}

const MODELS = {
  data: [
    { id: 'qwen2.5-7b-instruct', object: 'model' },
    { id: 'llama-3.2-3b', name: 'Llama 3.2 3B', context_length: 8192 },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenAICompatibleAdapter', () => {
  it('makes no request while no endpoint is configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenAICompatibleAdapter();

    expect(adapter.configured).toBe(false);
    expect(await adapter.connect()).toBe(false);
    expect(await adapter.getModels()).toEqual([]);

    const status = await adapter.getStatus();
    // "Not configured" rather than "offline": there is no address to be offline at.
    expect(status).toMatchObject({ connected: false, endpoint: '', models: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats a whitespace endpoint as unconfigured, and trims a real one', () => {
    expect(new OpenAICompatibleAdapter('   ').configured).toBe(false);
    expect(new OpenAICompatibleAdapter('  http://localhost:1234/v1/  ').endpoint).toBe('http://localhost:1234/v1');
  });

  it('lists what the server advertises, never as loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(MODELS)),
    );
    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');

    const models = await adapter.getModels();

    expect(models).toEqual([
      {
        id: 'qwen2.5-7b-instruct',
        name: 'qwen2.5-7b-instruct',
        modality: 'text',
        status: 'unloaded',
        runtime: 'openai-compatible',
      },
      {
        id: 'llama-3.2-3b',
        name: 'Llama 3.2 3B',
        modality: 'text',
        status: 'unloaded',
        runtime: 'openai-compatible',
        contextLength: 8192,
      },
    ]);
  });

  it('reports connected once the model list answers, and offline when it does not', async () => {
    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(MODELS)),
    );
    expect(await adapter.getStatus()).toMatchObject({ connected: true, endpoint: 'http://localhost:1234' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    // Still the configured endpoint, so the panel can say which address failed.
    expect(await adapter.getStatus()).toMatchObject({
      connected: false,
      endpoint: 'http://localhost:1234',
      models: [],
    });
  });

  it('refuses to load or unload, because the server owns its models', async () => {
    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');

    expect(await adapter.loadModel('llama-3.2-3b')).toBe(false);
    expect(await adapter.unloadModel('llama-3.2-3b')).toBe(false);
  });

  it('chats through the OpenAI surface', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toMatchObject({ model: 'llama-3.2-3b', stream: false });
      return jsonResponse({
        choices: [{ message: { content: 'hi there' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');
    const usage = vi.fn();
    const reply = await adapter.chat('llama-3.2-3b', [userMessage('hello')], { maxTokens: 64 }, undefined, usage);

    expect(reply).toBe('hi there');
    expect(usage).toHaveBeenCalledWith({ prompt: 3, completion: 2, total: 5 });
  });

  it('streams when the caller wants tokens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          'data: {"choices":[{"delta":{"content":"he"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"llo"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');
    const tokens: string[] = [];
    const reply = await adapter.chat('llama-3.2-3b', [userMessage('hello')], {}, (token) => tokens.push(token));

    expect(reply).toBe('hello');
    expect(tokens).toEqual(['he', 'llo']);
  });

  it('refuses to chat with nothing configured, and says where to fix it', async () => {
    const adapter = new OpenAICompatibleAdapter();

    await expect(adapter.chat('llama-3.2-3b', [userMessage('hello')], {})).rejects.toThrow(
      /No OpenAI-compatible server is configured/,
    );
  });

  it('reports its one modality', () => {
    // The adapter is text-only: the OpenAI surface also carries embeddings, but those are a
    // separate capability (`embedTexts`), not a modality the Models panel lists.
    expect(new OpenAICompatibleAdapter('http://localhost:1234').getSupportedModalities()).toEqual(['text']);
  });

  it('connects by listing models, and reports a server that will not answer', async () => {
    const reachable = new OpenAICompatibleAdapter('http://localhost:1234');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(MODELS)),
    );
    await expect(reachable.connect()).resolves.toBe(true);
    expect(reachable.isConnected()).toBe(true);

    const refused = new OpenAICompatibleAdapter('http://localhost:1234');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'nope' }, 500)),
    );
    await expect(refused.connect()).resolves.toBe(false);
    expect(refused.isConnected()).toBe(false);
  });

  it('refuses to connect while no endpoint is stored', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new OpenAICompatibleAdapter();

    // No address to be offline at: nothing is probed.
    await expect(adapter.connect()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forgets the connection on disconnect', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(MODELS)),
    );
    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');
    await adapter.connect();

    await adapter.disconnect();

    expect(adapter.isConnected()).toBe(false);
  });

  it('maps a completion onto a single user message', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
      expect(body.messages).toEqual([{ role: 'user', content: 'write a haiku' }]);
      return jsonResponse({ choices: [{ message: { content: 'done' } }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      new OpenAICompatibleAdapter('http://localhost:1234').complete('llama-3.2-3b', 'write a haiku', {}),
    ).resolves.toBe('done');
  });

  it('embeds through the shared OpenAI embeddings endpoint', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('http://localhost:1234/v1/embeddings');
      const body = JSON.parse(String(init?.body)) as { model: string; input: string[] };
      expect(body).toMatchObject({ model: 'nomic-embed', input: ['one', 'two'] });
      return jsonResponse({
        data: [
          { index: 0, embedding: [1, 0] },
          { index: 1, embedding: [0, 1] },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const vectors = await new OpenAICompatibleAdapter('http://localhost:1234').embedTexts('nomic-embed', [
      'one',
      'two',
    ]);

    expect(vectors).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it('forwards an abort signal when the caller passes one', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return jsonResponse({ data: [{ index: 0, embedding: [1] }] });
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    await expect(
      new OpenAICompatibleAdapter('http://localhost:1234').embedTexts('nomic-embed', ['one'], controller.signal),
    ).resolves.toEqual([[1]]);
  });

  it('refuses to embed with nothing configured', async () => {
    // Same gate as every other call here: the vector index must not probe an empty address.
    await expect(new OpenAICompatibleAdapter().embedTexts('nomic-embed', ['one'])).rejects.toThrow(
      'This OpenAI-compatible runtime has no endpoint configured.',
    );
  });

  it('survives a connection failure that is not an Error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw 'socket closed';
      }),
    );
    const adapter = new OpenAICompatibleAdapter('http://localhost:1234');

    // A transport can reject with a bare value; that must still be a `false`, not a crash.
    await expect(adapter.connect()).resolves.toBe(false);
    expect(adapter.isConnected()).toBe(false);
  });
});
