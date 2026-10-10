import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  transcribeAudio,
  synthesizeSpeech,
  type TranscribeResult,
  type SynthesizeResult,
} from '@/lib/services/audioService';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

describe('audioService', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('transcribeAudio', () => {
    it('requests the STT endpoint with default model and params when none are provided', async () => {
      mockApi.mockResolvedValue({ text: 'hello world' } as TranscribeResult);

      const result = await transcribeAudio({ audioDataUrl: 'data:audio/wav;base64,AAA' });

      expect(mockApi).toHaveBeenCalledTimes(1);
      const [path, init] = mockApi.mock.calls[0];
      expect(path).toBe('/api/audio/transcribe');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(init?.body as string)).toEqual({
        modelId: 'qwen3-asr',
        audioData: 'data:audio/wav;base64,AAA',
        params: { language: 'auto', translate: false },
      });
      expect(result).toEqual({ text: 'hello world' });
    });

    it('forwards a caller-supplied modelId and params verbatim', async () => {
      mockApi.mockResolvedValue({ text: 'ok' } as TranscribeResult);

      await transcribeAudio({
        modelId: 'my-asr',
        audioDataUrl: 'data:audio/wav;base64,BBB',
        params: { language: 'en', translate: true },
      });

      const [, init] = mockApi.mock.calls[0];
      expect(JSON.parse(init?.body as string)).toEqual({
        modelId: 'my-asr',
        audioData: 'data:audio/wav;base64,BBB',
        params: { language: 'en', translate: true },
      });
    });

    it('propagates errors from the api layer', async () => {
      mockApi.mockRejectedValue(new Error('ASR unavailable'));

      await expect(transcribeAudio({ audioDataUrl: 'data:audio/wav;base64,CCC' })).rejects.toThrow('ASR unavailable');
    });
  });

  describe('synthesizeSpeech', () => {
    it('requests the TTS endpoint with default model and params when none are provided', async () => {
      mockApi.mockResolvedValue({ audioFile: 'blob:mock' } as SynthesizeResult);

      const result = await synthesizeSpeech({ text: 'say something' });

      expect(mockApi).toHaveBeenCalledTimes(1);
      const [path, init] = mockApi.mock.calls[0];
      expect(path).toBe('/api/audio/synthesize');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(init?.body as string)).toEqual({
        modelId: 'default',
        text: 'say something',
        params: { speed: 1.0, pitch: 1.0, outputFormat: 'wav' },
      });
      expect(result).toEqual({ audioFile: 'blob:mock' });
    });

    it('forwards a caller-supplied modelId and params verbatim', async () => {
      mockApi.mockResolvedValue({ audioFile: 'blob:mock' } as SynthesizeResult);

      await synthesizeSpeech({
        modelId: 'my-tts',
        text: 'louder',
        params: { speed: 1.5, pitch: 0.8, outputFormat: 'mp3' },
      });

      const [, init] = mockApi.mock.calls[0];
      expect(JSON.parse(init?.body as string)).toEqual({
        modelId: 'my-tts',
        text: 'louder',
        params: { speed: 1.5, pitch: 0.8, outputFormat: 'mp3' },
      });
    });
  });
});
