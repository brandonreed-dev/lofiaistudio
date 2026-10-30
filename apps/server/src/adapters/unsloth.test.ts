import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { UnslothAdapter } from './unsloth.js';
import type { ChatMessage } from '@lofiaistudio/shared';

/**
 * The adapter talks to Unsloth Desktop's local server with the global `fetch`,
 * so every test stubs it and routes by URL. Generated media is archived into
 * `LOFIAISTUDIO_CONFIG_DIR/outputs/...`, pointed at a throwaway directory.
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

/** Status endpoints in their "nothing loaded yet" shape. */
function emptyStatusRoutes(url: string): Response | null {
  if (url.includes('/api/inference/images/status')) return jsonResponse({ loaded: false });
  if (url.includes('/api/inference/video/status')) return jsonResponse({ loaded: false });
  if (url.includes('/api/inference/audio/stt/status')) {
    return jsonResponse({ available: true, loaded_model: null, default_model: 'whisper-large-v3' });
  }
  return null;
}

describe('UnslothAdapter', () => {
  let root: string;
  const originalConfigDir = process.env.LOFIAISTUDIO_CONFIG_DIR;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'lofiaistudio-unsloth-'));
    process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  });

  afterEach(() => {
    if (originalConfigDir === undefined) delete process.env.LOFIAISTUDIO_CONFIG_DIR;
    else process.env.LOFIAISTUDIO_CONFIG_DIR = originalConfigDir;
    rmSync(root, { recursive: true, force: true });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('supports all four modalities', () => {
    expect(new UnslothAdapter().getSupportedModalities()).toEqual(['text', 'image', 'video', 'audio']);
  });

  it('answers a tool round on its own chat surface, keeping its sampling knobs', async () => {
    // Step 4 of the sprint was conditional on Unsloth's surface being OpenAI-shaped; this is the check.
    const mock = vi.fn(async () =>
      jsonResponse({
        choices: [{ message: { tool_calls: [{ id: 'c1', function: { name: 's_mail', arguments: '{"q":"x"}' } }] } }],
        usage: { prompt_tokens: 5, completion_tokens: 1 },
      }),
    );
    vi.stubGlobal('fetch', mock);

    const { message, usage } = await new UnslothAdapter().chatCompleteRound(
      'unsloth/Qwen3-4B-GGUF',
      [
        { role: 'user', content: 'check my mail' },
        { role: 'assistant', toolCalls: [{ id: 'c1', name: 's_mail', arguments: '{}' }] },
        { role: 'tool', toolCallId: 'c1', name: 's_mail', content: 'nothing' },
      ],
      { temperature: 0.1, topK: 20, minP: 0.05, repeatPenalty: 1.1 },
      [{ type: 'function', function: { name: 's_mail' } }],
    );

    expect(String(mock.mock.calls[0]?.[0])).toBe('http://localhost:8888/v1/chat/completions');
    const body = JSON.parse(String(mock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    // The panel's Unsloth-specific controls reach a tool round too, or a skill would run at other settings.
    expect(body).toMatchObject({ top_k: 20, min_p: 0.05, repetition_penalty: 1.1, stream: false });
    expect(body.tools).toEqual([{ type: 'function', function: { name: 's_mail' } }]);
    // Translated to this protocol: an id on the assistant call, `tool_call_id` on the result.
    expect(body.messages).toEqual([
      { role: 'user', content: 'check my mail' },
      {
        role: 'assistant',
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 's_mail', arguments: '{}' } }],
      },
      { role: 'tool', content: 'nothing', tool_call_id: 'c1' },
    ]);
    expect(message.toolCalls).toEqual([{ id: 'c1', name: 's_mail', arguments: '{"q":"x"}' }]);
    expect(usage).toEqual({ prompt: 5, completion: 1, total: 6 });
  });

  it('omits tools when there are none, so a tool-free round is still one request', async () => {
    const mock = vi.fn(async () => jsonResponse({ choices: [{ message: { content: 'plain answer' } }] }));
    vi.stubGlobal('fetch', mock);

    const { message } = await new UnslothAdapter().chatCompleteRound('m', [{ role: 'user', content: 'hi' }], {});

    const body = JSON.parse(String(mock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('tools');
    expect(body.stream).toBe(false);
    expect(message).toEqual({ role: 'assistant', content: 'plain answer' });
  });

  it('connects through the OpenAI-compatible model list and maps every model kind', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/models')) {
          return jsonResponse({ data: [{ id: 'unsloth/Qwen3-4B-GGUF', object: 'model', owned_by: 'local' }] });
        }
        if (url.includes('/api/inference/images/status')) {
          return jsonResponse({ loaded: true, repo_id: 'unsloth/Qwen-Image-2.1-GGUF', family: 'qwen_image' });
        }
        if (url.includes('/api/inference/video/status')) {
          return jsonResponse({ loaded: true, repo_id: 'unsloth/MiniMax-H3-GGUF', family: 'minimax_h3' });
        }
        if (url.includes('/api/inference/audio/stt/status')) {
          return jsonResponse({ available: true, loaded_model: 'whisper-large-v3' });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const adapter = new UnslothAdapter('http://localhost:8888');
    await expect(adapter.connect()).resolves.toBe(true);

    const models = await adapter.getModels();
    expect(models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'unsloth/Qwen3-4B-GGUF', modality: 'text', runtime: 'unsloth' }),
        expect.objectContaining({
          id: 'unsloth/Qwen-Image-2.1-GGUF',
          modality: 'image',
          name: 'Qwen-Image-2.1 (GGUF)',
        }),
        expect.objectContaining({ id: 'unsloth/MiniMax-H3-GGUF', modality: 'video' }),
        expect.objectContaining({ id: 'whisper-large-v3', modality: 'audio', type: 'stt', status: 'loaded' }),
        expect.objectContaining({ id: 'default', modality: 'audio', type: 'tts' }),
      ]),
    );
  });

  it('routes /v1/models media tasks to STT/TTS audio models instead of text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/models')) {
          return jsonResponse({
            data: [
              { id: 'unsloth/Qwen3-4B-GGUF', object: 'model' },
              { id: 'unsloth/Spark-TTS-0.5B', object: 'model', task: 'text-to-speech', loaded: true },
              {
                id: 'qwen3-asr-0.6b',
                object: 'model',
                task: 'automatic-speech-recognition',
                loaded: false,
                quant: 'Q8_0',
              },
              { id: 'unsloth/Qwen-Image-2.1-GGUF', object: 'model', task: 'text-to-image' },
            ],
          });
        }
        if (url.includes('/api/inference/images/status')) return jsonResponse({ loaded: false });
        if (url.includes('/api/inference/video/status')) return jsonResponse({ loaded: false });
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const adapter = new UnslothAdapter('http://localhost:8888');
    await adapter.connect();
    const models = await adapter.getModels();

    // Media models never leak into the text list.
    expect(models.filter((m) => m.modality === 'text').map((m) => m.id)).toEqual(['unsloth/Qwen3-4B-GGUF']);

    // The downloaded STT/TTS models surface with readable names, not a synthesized default.
    expect(models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'qwen3-asr-0.6b',
          modality: 'audio',
          type: 'stt',
          status: 'unloaded',
          name: 'Qwen3-ASR 0.6B',
        }),
        expect.objectContaining({
          id: 'unsloth/Spark-TTS-0.5B',
          modality: 'audio',
          type: 'tts',
          status: 'loaded',
          name: 'Spark-TTS 0.5B',
        }),
      ]),
    );
    expect(models.some((m) => m.modality === 'audio' && m.id === 'default')).toBe(false);
  });

  it('surfaces downloaded video models from /v1/models even when none is loaded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/models')) {
          return jsonResponse({
            data: [
              { id: 'unsloth/Qwen3-4B-GGUF', object: 'model' },
              {
                id: 'unsloth/Wan2.2-T2V-A14B-GGUF',
                object: 'model',
                task: 'text-to-video',
                loaded: false,
                quant: 'Q8_0',
              },
            ],
          });
        }
        if (url.includes('/api/inference/images/status')) return jsonResponse({ loaded: false });
        if (url.includes('/api/inference/video/status')) return jsonResponse({ loaded: false });
        if (url.includes('/api/inference/audio/stt/status')) {
          return jsonResponse({ available: true, loaded_model: null, default_model: 'whisper-large-v3' });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const adapter = new UnslothAdapter('http://localhost:8888');
    await adapter.connect();
    const models = await adapter.getModels();

    // A downloaded-but-unloaded video model is reported (status 'unloaded')...
    expect(models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'unsloth/Wan2.2-T2V-A14B-GGUF', modality: 'video', status: 'unloaded' }),
      ]),
    );
    // ...and never leaks into the text list.
    expect(models.filter((m) => m.modality === 'text').map((m) => m.id)).toEqual(['unsloth/Qwen3-4B-GGUF']);
  });

  it('sends the API key as a bearer token when one is configured', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new UnslothAdapter('http://localhost:8888/', 'sk-unsloth-test');
    await adapter.connect();

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:8888/v1/models');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: 'Bearer sk-unsloth-test' });
  });

  it('reports offline without throwing when the server is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );

    const adapter = new UnslothAdapter();
    await expect(adapter.connect()).resolves.toBe(false);

    const status = await adapter.getStatus();
    expect(status).toMatchObject({ type: 'unsloth', connected: false, models: [] });
  });

  it('streams chat deltas through onToken and maps the sampling knobs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('http://localhost:8888/v1/chat/completions');
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toMatchObject({
        model: 'qwen-local',
        stream: true,
        temperature: 0.5,
        top_p: 0.9,
        top_k: 20,
        min_p: 0.05,
        repetition_penalty: 1.1,
        max_tokens: 256,
      });
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" there"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new UnslothAdapter();
    const tokens: string[] = [];
    const text = await adapter.chat(
      'qwen-local',
      [userMessage('hello')],
      { temperature: 0.5, topP: 0.9, topK: 20, minP: 0.05, repeatPenalty: 1.1, maxTokens: 256 },
      (token) => tokens.push(token),
    );

    expect(text).toBe('Hi there');
    expect(tokens).toEqual(['Hi', ' there']);
  });

  it('returns the message content for a non-streaming completion', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.stream).toBe(false);
        return jsonResponse({ choices: [{ message: { content: 'done' } }] });
      }),
    );

    const adapter = new UnslothAdapter();
    await expect(adapter.complete('qwen-local', 'prompt', {})).resolves.toBe('done');
  });

  it('reports OpenAI-style usage from a non-streaming reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          choices: [{ message: { content: 'done' } }],
          usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 },
        }),
      ),
    );

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    await new UnslothAdapter().complete('qwen-local', 'prompt', {}, undefined, (usage) => reported.push(usage));

    expect(reported).toEqual([{ prompt: 10, completion: 6, total: 16 }]);
  });

  it('reads llama.cpp timings from the final streaming frame', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          'data: {"choices":[{"delta":{"content":"Hi"}}]}\n\n',
          'data: {"choices":[{"delta":{}}],"timings":{"prompt_n":12,"predicted_n":5}}\n\n',
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const reported: Array<{ prompt?: number; completion?: number; total?: number }> = [];
    const text = await new UnslothAdapter().chat(
      'qwen-local',
      [userMessage('hello')],
      {},
      () => {},
      (usage) => reported.push(usage),
    );

    expect(text).toBe('Hi');
    expect(reported).toEqual([{ prompt: 12, completion: 5, total: 17 }]);
  });

  it('generates images, archives the gallery PNGs, and returns Studio URLs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/v1/models')) return jsonResponse({ data: [] });
      if (url.includes('/api/inference/images/status')) {
        return jsonResponse({ loaded: true, repo_id: 'unsloth/Qwen-Image-2.1-GGUF' });
      }
      if (url.includes('/api/inference/video/status')) return jsonResponse({ loaded: false });
      if (url.includes('/api/inference/audio/stt/status')) return jsonResponse({ loaded_model: null });
      if (url.endsWith('/api/inference/images/generate')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body).toMatchObject({ prompt: 'a cat', width: 1024, steps: 9, batch_size: 2, seed: 5 });
        return jsonResponse({
          images: [
            { id: 'img-1', seed: 111, url: '/api/inference/images/gallery/img-1/file' },
            { id: 'img-2', seed: 112, url: '/api/inference/images/gallery/img-2/file' },
          ],
        });
      }
      if (url.includes('/api/inference/images/gallery/img-1/file')) {
        return new Response(new Uint8Array([9, 9]));
      }
      if (url.includes('/api/inference/images/gallery/img-2/file')) {
        return new Response(new Uint8Array([8, 8]));
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new UnslothAdapter('http://localhost:8888', 'sk-unsloth-k');
    const result = await adapter.textToImage('unsloth/Qwen-Image-2.1-GGUF', 'a cat', null, {
      width: 1024,
      height: 1024,
      steps: 9,
      batchSize: 2,
      seed: 5,
    });

    expect(result.seeds).toEqual([111, 112]);
    expect(result.images).toHaveLength(2);
    expect(result.images[0]).toContain('/api/files/lofiaistudio/images/');
    expect(result.images[0]).toContain('unsloth-img-1.png');

    // The gallery download is authorised with the same bearer key.
    const galleryCall = fetchMock.mock.calls.find(([input]) => String(input).includes('gallery/img-1/file'));
    expect((galleryCall?.[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer sk-unsloth-k' });
  });

  it('refuses to generate when the selected diffusion model is not the resident one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/v1/models')) return jsonResponse({ data: [] });
        if (url.includes('/api/inference/images/status')) {
          return jsonResponse({ loaded: true, repo_id: 'unsloth/Other-Model' });
        }
        const empty = emptyStatusRoutes(url);
        if (empty) return empty;
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const adapter = new UnslothAdapter();
    await expect(adapter.textToImage('unsloth/Qwen-Image-2.1-GGUF', 'a cat', null, {})).rejects.toThrow(
      /has unsloth\/Other-Model loaded/,
    );
  });

  it('synthesizes speech into the Studio outputs directory', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/v1/audio/speech')) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          expect(body).toMatchObject({ input: 'hello', response_format: 'wav' });
          // 'default' means "whatever the app has resident" — no model field.
          expect(body.model).toBeUndefined();
          return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }),
    );

    const adapter = new UnslothAdapter();
    const result = await adapter.synthesize('default', 'hello', {});

    expect(result.audioFile).toMatch(/^\/api\/files\/lofiaistudio\/audio\//);
    const folders = readdirSync(join(root, 'outputs', 'audio'));
    expect(existsSync(join(root, 'outputs', 'audio', folders[0], 'unsloth-speech.wav'))).toBe(true);
  });

  it('transcribes a data-URL clip through the OpenAI-compatible route', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/v1/audio/transcriptions')) {
        expect(init?.body).toBeInstanceOf(FormData);
        return jsonResponse({ text: 'hello world' });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new UnslothAdapter();
    const dataUrl = `data:audio/wav;base64,${Buffer.from([1, 2, 3]).toString('base64')}`;
    await expect(adapter.transcribe('whisper-large-v3', dataUrl, { language: 'en' })).resolves.toEqual({
      text: 'hello world',
      duration: 0,
    });

    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get('language')).toBe('en');
    expect(form.get('model')).toBe('whisper-large-v3');
    expect(form.get('response_format')).toBe('json');
  });
});
