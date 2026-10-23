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
});
