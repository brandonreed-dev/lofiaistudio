import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElevenLabsAdapter } from './elevenLabs.js';

/**
 * ElevenLabs — the audio half of the cloud catalogue.
 *
 * Three provider-specific rules, all pinned here because each one is a 401 or 404 waiting to
 * happen: the key rides in `xi-api-key` (not `Authorization`), the request is addressed to a
 * voice id with the model in the body, and an unknown voice is the account's problem rather than
 * a silent empty file.
 */
let fetchMock: ReturnType<typeof vi.fn>;

function stubFetch(response: Response | (() => Response)) {
  fetchMock = vi.fn(async () => (typeof response === 'function' ? response() : response));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function audioResponse(bytes = 'RIFF') {
  return new Response(new Uint8Array(Buffer.from(bytes, 'utf8')), { status: 200 });
}

function headersOf(call: number): Record<string, string> {
  return (fetchMock.mock.calls[call]?.[1]?.headers ?? {}) as Record<string, string>;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ElevenLabsAdapter', () => {
  it('declares audio only and names itself', () => {
    const adapter = new ElevenLabsAdapter('el-key');

    expect(adapter.provider).toBe('elevenlabs');
    expect(adapter.name).toBe('ElevenLabs');
    expect(adapter.supportedModalities).toEqual(['audio']);
  });

  it('sends the key in xi-api-key, not as a bearer token', async () => {
    stubFetch(audioResponse());

    await new ElevenLabsAdapter('el-key').synthesize('', 'hello', {});

    const headers = headersOf(0);
    expect(headers['xi-api-key']).toBe('el-key');
    expect(headers.Authorization).toBeUndefined();
  });

  it('addresses the request to the chosen voice and returns a data URL', async () => {
    const fetch = stubFetch(audioResponse('RIFF'));

    const result = await new ElevenLabsAdapter('el-key').synthesize('', 'hello', {
      voice: 'voice-123',
      outputFormat: 'mp3_22050_32',
    });

    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/voice-123?output_format=mp3_22050_32',
    );
    expect(result.audioData).toBe(`data:audio/mpeg;base64,${Buffer.from('RIFF', 'utf8').toString('base64')}`);
  });

  it('falls back to the public default voice and the provider default format', async () => {
    const fetch = stubFetch(audioResponse());

    await new ElevenLabsAdapter('el-key').synthesize('', 'hello', {});

    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM?output_format=mp3_44100_128',
    );
  });

  it('ignores a format ElevenLabs does not serve', async () => {
    const fetch = stubFetch(audioResponse());

    await new ElevenLabsAdapter('el-key').synthesize('', 'hello', { outputFormat: 'wav' });

    expect(fetch.mock.calls[0]?.[0]).toMatch(/output_format=mp3_44100_128$/);
  });

  it('sends the model in the body, defaulting to the multilingual one', async () => {
    stubFetch(() => audioResponse());

    await new ElevenLabsAdapter('el-key').synthesize('', 'hello', {});
    await new ElevenLabsAdapter('el-key').synthesize('eleven_turbo_v2', 'hello', { speed: 1.2 });

    const first = JSON.parse(String((fetchMock.mock.calls[0]?.[1]?.body as string) ?? '{}')) as Record<string, unknown>;
    const second = JSON.parse(String((fetchMock.mock.calls[1]?.[1]?.body as string) ?? '{}')) as Record<
      string,
      unknown
    >;

    expect(first.model_id).toBe('eleven_multilingual_v2');
    expect(second.model_id).toBe('eleven_turbo_v2');
    expect(second.voice_settings).toEqual({ speed: 1.2 });
    // No speed → no voice_settings at all, rather than `{ speed: undefined }`.
    expect(first.voice_settings).toBeUndefined();
  });

  it('surfaces the provider message on failure', async () => {
    stubFetch(new Response('voice_not_found', { status: 404 }));

    await expect(new ElevenLabsAdapter('el-key').synthesize('', 'hello', { voice: 'nope' })).rejects.toThrow(
      /ElevenLabs error \(404\): voice_not_found/,
    );
  });

  it('validates against /v1/user with the same header', async () => {
    stubFetch(new Response('{}', { status: 200 }));
    expect(await new ElevenLabsAdapter('el-key').validateConnection()).toBe(true);
    expect(headersOf(0)['xi-api-key']).toBe('el-key');

    stubFetch(new Response('nope', { status: 401 }));
    expect(await new ElevenLabsAdapter('bad').validateConnection()).toBe(false);

    stubFetch(() => {
      throw new TypeError('fetch failed');
    });
    expect(await new ElevenLabsAdapter('el-key').validateConnection()).toBe(false);
  });

  it('refuses text generation in words', async () => {
    const adapter = new ElevenLabsAdapter('el-key');

    await expect(adapter.chat()).rejects.toThrow(/does not support text generation/);
    await expect(adapter.complete()).rejects.toThrow(/does not support text generation/);
  });
});
