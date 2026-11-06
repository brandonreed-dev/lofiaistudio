import { afterEach, describe, expect, it, vi } from 'vitest';
import { Qwen3ASRAdapter } from './qwen3-asr.js';
import { Qwen3TTSAdapter } from './qwen3-tts.js';

/**
 * The two Qwen3 audio wrappers.
 *
 * They are thin by design: connection, catalog and lifecycle come from `Qwen3AudioAdapterBase`,
 * and all that differs is the direction. What is worth pinning is the **payload** — an external
 * service reads these field names, so a rename here is a silent 422 at run time rather than a
 * type error — and the failure surface: a non-2xx must throw with the service's own words, because
 * "transcription failed" with no status is the message this replaces.
 */
const ENDPOINT = 'http://audio.test:8001';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stub `fetch` with one JSON response and hand back the spy. */
function stubJson(body: unknown, init: { ok?: boolean; status?: number; contentType?: string } = {}) {
  const fetchMock = vi.fn(async () => ({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: { get: () => init.contentType ?? 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Qwen3ASRAdapter.transcribe', () => {
  it('posts the model, the audio and the language the caller asked for', async () => {
    const fetchMock = stubJson({ text: '  hello world  ', duration: 1.5 });

    const result = await new Qwen3ASRAdapter(ENDPOINT).transcribe('qwen3-asr', 'data:audio/wav;base64,AAA', {
      language: 'es',
      translate: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string; method: string }];
    expect(url).toBe(`${ENDPOINT}/transcribe`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      model: 'qwen3-asr',
      audio: 'data:audio/wav;base64,AAA',
      language: 'es',
      translate: true,
    });

    // The service's own whitespace is trimmed; a missing duration is `0`, not `NaN`.
    expect(result).toEqual({ text: 'hello world', duration: 1.5 });
  });

  it('reports a missing duration as zero rather than undefined', async () => {
    stubJson({ text: 'hi' });

    const result = await new Qwen3ASRAdapter(ENDPOINT).transcribe('m', 'data:audio/wav;base64,AAA', {});

    expect(result.duration).toBe(0);
  });

  it('throws with the status and the service’s own message', async () => {
    stubJson({ error: 'model not loaded' }, { ok: false, status: 503 });

    await expect(new Qwen3ASRAdapter(ENDPOINT).transcribe('m', 'audio', {})).rejects.toThrow(
      /Qwen3 ASR transcription failed: HTTP 503 - .*model not loaded/,
    );
  });
});

describe('Qwen3TTSAdapter.synthesize', () => {
  it('posts the voice, the text and the sampling the caller asked for', async () => {
    const fetchMock = stubJson({ audioFile: 'data:audio/wav;base64,BBB', duration: 2 });

    const result = await new Qwen3TTSAdapter(ENDPOINT).synthesize('voice-1', 'say this', {
      speed: 1.25,
      pitch: 0.5,
      outputFormat: 'wav',
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe(`${ENDPOINT}/synthesize`);
    expect(JSON.parse(init.body)).toEqual({
      model: 'voice-1',
      text: 'say this',
      speed: 1.25,
      pitch: 0.5,
      format: 'wav',
    });
    expect(result.audioFile).toBe('data:audio/wav;base64,BBB');
  });

  it('throws with the status and the service’s own message', async () => {
    stubJson({ error: 'voice missing' }, { ok: false, status: 400 });

    await expect(new Qwen3TTSAdapter(ENDPOINT).synthesize('v', 'text', {})).rejects.toThrow(
      /Qwen3 TTS synthesis failed: HTTP 400 - .*voice missing/,
    );
  });
});
