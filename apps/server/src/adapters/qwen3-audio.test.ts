import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioModel } from '@lofiaistudio/shared';
import { Qwen3ASRAdapter } from './qwen3-asr.js';
import { Qwen3TTSAdapter } from './qwen3-tts.js';

/**
 * Both adapters talk to one service with the global `fetch`, so every test stubs it and
 * routes by URL.
 *
 * The pair shares `Qwen3AudioAdapterBase`, so these tests exercise the shared paths
 * through the concrete adapters — which is the point: one catalog payload has to yield
 * STT models from one and TTS models from the other, and each has to read its own
 * legacy list. None of that was covered before the base existed.
 */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Route the stubbed fetch by URL; unhandled URLs answer with an empty catalog. */
function stubFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A catalog in the newest shape, carrying both directions. */
const MIXED_CATALOG = {
  models: [
    { id: 'whisper-local', type: 'stt', languages: ['en', 'de'] },
    { id: 'voice-local', type: 'tts' },
  ],
};

const catalogOnly = (body: unknown) => (url: string) =>
  url.includes('/models') ? jsonResponse(body) : jsonResponse({ status: 'ok' });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Qwen3 audio adapters — shared catalog handling', () => {
  it('splits one catalog by direction', async () => {
    stubFetch(catalogOnly(MIXED_CATALOG));

    expect((await new Qwen3ASRAdapter().getModels()).map((m) => m.id)).toEqual(['whisper-local']);
    expect((await new Qwen3TTSAdapter().getModels()).map((m) => m.id)).toEqual(['voice-local']);
  });

  it('stamps its own direction, runtime and default languages', async () => {
    stubFetch(catalogOnly({ models: [{ id: 'x', type: 'stt' }] }));

    const [model] = (await new Qwen3ASRAdapter().getModels()) as AudioModel[];
    expect(model).toMatchObject({
      id: 'x',
      name: 'x',
      type: 'stt',
      runtime: 'qwen3-asr',
      status: 'loaded',
      languages: ['auto', 'en'],
    });
  });

  it('keeps the languages a model declares over the defaults', async () => {
    stubFetch(catalogOnly({ models: [{ id: 'x', type: 'stt', languages: ['fr'], sampleRate: 16000 }] }));

    const [model] = (await new Qwen3ASRAdapter().getModels()) as AudioModel[];
    expect(model.languages).toEqual(['fr']);
    expect(model.sampleRate).toBe(16000);
  });

  it('reads the legacy per-direction list', async () => {
    stubFetch(catalogOnly({ sttModels: [{ id: 'legacy-stt' }] }));

    expect((await new Qwen3ASRAdapter().getModels()).map((m) => m.id)).toEqual(['legacy-stt']);
  });

  it('ignores the other direction’s legacy list and falls back', async () => {
    // The config's `legacyListKey` is what keeps the two apart.
    stubFetch(catalogOnly({ ttsModels: [{ id: 'legacy-tts' }] }));

    expect((await new Qwen3ASRAdapter().getModels()).map((m) => m.id)).toEqual(['qwen3-asr']);
  });

  it('reads voices as TTS models', async () => {
    stubFetch(catalogOnly({ voices: [{ id: 'v1', name: 'Narrator', language: 'es' }] }));

    const models = (await new Qwen3TTSAdapter().getModels()) as AudioModel[];
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({ id: 'v1', name: 'Narrator', type: 'tts', languages: ['es'] });
  });

  it('reports its fallback entry when the catalog call fails', async () => {
    stubFetch((url) => (url.includes('/models') ? jsonResponse({ error: 'boom' }, 500) : jsonResponse({})));

    expect((await new Qwen3TTSAdapter().getModels()).map((m) => m.id)).toEqual(['qwen3-tts']);
  });

  it('reports its fallback entry for an empty catalog', async () => {
    stubFetch(catalogOnly({ models: [] }));

    expect((await new Qwen3ASRAdapter().getModels()).map((m) => m.id)).toEqual(['qwen3-asr']);
  });
});

describe('Qwen3 audio adapters — shared lifecycle', () => {
  it('connects and loads the catalog', async () => {
    const fetchMock = stubFetch((url) =>
      url.includes('/health') ? jsonResponse({ status: 'ok' }) : jsonResponse(MIXED_CATALOG)
    );

    const adapter = new Qwen3TTSAdapter();
    await expect(adapter.connect()).resolves.toBe(true);
    expect(adapter.isConnected()).toBe(true);
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      expect.stringContaining('/health'),
      expect.stringContaining('/models'),
    ]);
  });

  it('stays disconnected when the service is unreachable', async () => {
    stubFetch(() => {
      throw new Error('ECONNREFUSED');
    });

    const adapter = new Qwen3ASRAdapter();
    await expect(adapter.connect()).resolves.toBe(false);
    expect(adapter.isConnected()).toBe(false);
  });

  it('reports status with the catalog when healthy', async () => {
    stubFetch((url) => (url.includes('/health') ? jsonResponse({}) : jsonResponse(MIXED_CATALOG)));

    const status = await new Qwen3ASRAdapter().getStatus();
    expect(status).toMatchObject({ type: 'qwen3-asr', connected: true, endpoint: 'http://localhost:8001' });
    expect(status.models.map((m) => m.id)).toEqual(['whisper-local']);
  });

  it('reports a disconnected status when /health fails', async () => {
    stubFetch((url) => (url.includes('/health') ? jsonResponse({}, 503) : jsonResponse({})));

    const status = await new Qwen3ASRAdapter().getStatus();
    expect(status).toMatchObject({ type: 'qwen3-asr', connected: false, models: [] });
  });

  it('loads and unloads a known model and refuses an unknown one', async () => {
    stubFetch(catalogOnly(MIXED_CATALOG));

    const adapter = new Qwen3ASRAdapter();
    const [model] = await adapter.getModels();

    await expect(adapter.loadModel('whisper-local')).resolves.toBe(true);
    expect(model.status).toBe('loaded');

    await expect(adapter.unloadModel('whisper-local')).resolves.toBe(true);
    expect(model.status).toBe('unloaded');

    await expect(adapter.loadModel('nope')).resolves.toBe(false);
    await expect(adapter.unloadModel('nope')).resolves.toBe(false);
  });

  it('clears its connection on disconnect', async () => {
    stubFetch((url) => (url.includes('/health') ? jsonResponse({}) : jsonResponse(MIXED_CATALOG)));

    const adapter = new Qwen3ASRAdapter();
    await adapter.connect();
    await adapter.disconnect();
    expect(adapter.isConnected()).toBe(false);
  });

  it('uses its own endpoint when one is given', async () => {
    const fetchMock = stubFetch(catalogOnly(MIXED_CATALOG));

    await new Qwen3ASRAdapter('http://127.0.0.1:9999').getModels();
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://127.0.0.1:9999/models');
  });
});

describe('Qwen3ASRAdapter.transcribe', () => {
  it('posts the request and trims the text', async () => {
    const fetchMock = stubFetch((url) =>
      url.includes('/transcribe') ? jsonResponse({ text: '  hello there  ', duration: 1.5 }) : jsonResponse({})
    );

    const result = await new Qwen3ASRAdapter().transcribe('m1', 'data:audio/wav;base64,AAAA', {
      language: 'en',
      translate: false,
    });

    expect(result).toEqual({ text: 'hello there', duration: 1.5 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/transcribe');
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      model: 'm1',
      audio: 'data:audio/wav;base64,AAAA',
      language: 'en',
      translate: false,
    });
  });

  it('defaults a missing duration to zero', async () => {
    stubFetch((url) => (url.includes('/transcribe') ? jsonResponse({ text: 'ok' }) : jsonResponse({})));

    await expect(new Qwen3ASRAdapter().transcribe('m1', 'x', {})).resolves.toEqual({ text: 'ok', duration: 0 });
  });

  it('surfaces the service error message', async () => {
    stubFetch((url) =>
      url.includes('/transcribe') ? new Response('model not loaded', { status: 503 }) : jsonResponse({})
    );

    await expect(new Qwen3ASRAdapter().transcribe('m1', 'x', {})).rejects.toThrow(
      /HTTP 503 - model not loaded/
    );
  });
});

describe('Qwen3TTSAdapter.synthesize', () => {
  const synthesizeRoutes = (response: Response) => (url: string) =>
    url.includes('/synthesize') ? response : jsonResponse({});

  it('wraps base64 audio from a JSON response', async () => {
    stubFetch(synthesizeRoutes(jsonResponse({ audio: 'QUJD', format: 'wav', duration: 2 })));

    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).resolves.toEqual({
      audioFile: 'data:audio/wav;base64,QUJD',
      duration: 2,
    });
  });

  it('passes through an audioFile the service already wrote', async () => {
    stubFetch(synthesizeRoutes(jsonResponse({ audioFile: '/tmp/out.wav', duration: 3 })));

    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).resolves.toEqual({
      audioFile: '/tmp/out.wav',
      duration: 3,
    });
  });

  it('wraps raw audio bytes and infers the format', async () => {
    stubFetch(
      synthesizeRoutes(
        new Response(Buffer.from([1, 2, 3]), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } })
      )
    );

    const result = await new Qwen3TTSAdapter().synthesize('m1', 'hi', {});
    expect(result.audioFile).toBe(`data:audio/mp3;base64,${Buffer.from([1, 2, 3]).toString('base64')}`);
    expect(result.duration).toBe(0);
  });

  it('infers ogg and defaults unknown types to wav', async () => {
    const bytes = Buffer.from([9, 8]).toString('base64');

    stubFetch(
      synthesizeRoutes(
        new Response(Buffer.from([9, 8]), { status: 200, headers: { 'Content-Type': 'audio/ogg' } })
      )
    );
    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).resolves.toEqual({
      audioFile: `data:audio/ogg;base64,${bytes}`,
      duration: 0,
    });

    stubFetch(
      synthesizeRoutes(
        new Response(Buffer.from([9, 8]), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })
      )
    );
    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).resolves.toEqual({
      audioFile: `data:audio/wav;base64,${bytes}`,
      duration: 0,
    });
  });

  it('rejects a JSON response with no audio', async () => {
    stubFetch(synthesizeRoutes(jsonResponse({ duration: 1 })));

    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).rejects.toThrow(
      /did not include audio data/
    );
  });

  it('surfaces the service error message', async () => {
    stubFetch(synthesizeRoutes(new Response('voice unknown', { status: 400 })));

    await expect(new Qwen3TTSAdapter().synthesize('m1', 'hi', {})).rejects.toThrow(
      /HTTP 400 - voice unknown/
    );
  });
});
