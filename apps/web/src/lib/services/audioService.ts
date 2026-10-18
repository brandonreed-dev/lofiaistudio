import type { AudioParams, TranscriptSegment } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Audio network layer used by `VoiceInput` / `VoiceOutput` and the audio panel.
 * Keeps `fetch`/`api` calls out of components (SRP).
 */

export interface TranscribeResult {
  text: string;
  duration?: number;
  language?: string;
  /**
   * Timed spans, when the engine reports them. Declared on the *response* only —
   * no adapter emits segments today (see `TranscriptSegment`), so this is the
   * seam that lets the panel's timestamped rows and `.srt` export switch on by
   * themselves once one does.
   */
  segments?: TranscriptSegment[];
}

export interface SynthesizeResult {
  audioFile: string;
  /** Populated by the legacy /api/tts route; kept optional for defensive mapping. */
  audioUrl?: string;
  duration?: number;
  voice?: string;
}

/** Sends a base64 audio data URL to the STT endpoint. */
export async function transcribeAudio(options: {
  modelId?: string | null;
  audioDataUrl: string;
  params?: Partial<AudioParams>;
  /** Provider/runtime that owns the selected STT model (e.g. 'unsloth'). */
  runtime?: string | null;
}): Promise<TranscribeResult> {
  return api<TranscribeResult>('/api/audio/transcribe', {
    method: 'POST',
    body: JSON.stringify({
      modelId: options.modelId || 'qwen3-asr',
      audioData: options.audioDataUrl,
      params: options.params ?? { language: 'auto', translate: false },
      ...(options.runtime ? { runtime: options.runtime } : {}),
    }),
  });
}

/** Requests speech synthesis for a text fragment. */
export async function synthesizeSpeech(options: {
  modelId?: string | null;
  text: string;
  params?: Partial<AudioParams>;
  /** Provider/runtime that owns the selected TTS model (e.g. 'unsloth'). */
  runtime?: string | null;
}): Promise<SynthesizeResult> {
  return api<SynthesizeResult>('/api/audio/synthesize', {
    method: 'POST',
    body: JSON.stringify({
      modelId: options.modelId || 'default',
      text: options.text,
      params: options.params ?? { speed: 1.0, pitch: 1.0, outputFormat: 'wav' },
      ...(options.runtime ? { runtime: options.runtime } : {}),
    }),
  });
}
