import type { AudioParams } from '@lofiaistudio/shared';
import type { SttAdapter } from './base.js';
import { Qwen3AudioAdapterBase, type Qwen3AudioConfig } from './qwen3-audio.js';

interface Qwen3TranscribeResponse {
  text: string;
  duration?: number;
  language?: string;
}

/** Connection, catalog and lifecycle come from the base; only the direction differs. */
const CONFIG: Qwen3AudioConfig = {
  kind: 'stt',
  logScope: 'qwen3-asr',
  label: 'Qwen3 ASR',
  legacyListKey: 'sttModels',
  defaultLanguages: ['auto', 'en'],
  fallbackModel: {
    id: 'qwen3-asr',
    name: 'Qwen3 ASR',
    modality: 'audio',
    type: 'stt',
    status: 'loaded',
    runtime: 'qwen3-asr',
    languages: ['auto', 'en', 'es', 'fr', 'de', 'ja', 'zh'],
  },
};

/** Speech-to-text via the local Qwen3 audio service. */
export class Qwen3ASRAdapter extends Qwen3AudioAdapterBase implements SttAdapter {
  readonly type = 'qwen3-asr' as const;

  constructor(endpoint: string = 'http://localhost:8001') {
    super(endpoint, CONFIG);
  }

  async transcribe(
    modelId: string,
    audioData: string,
    params: AudioParams,
  ): Promise<{ text: string; duration: number }> {
    const response = await fetch(`${this._endpoint}/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        audio: audioData,
        language: params.language,
        translate: params.translate,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Qwen3 ASR transcription failed: HTTP ${response.status} - ${errorText}`);
    }

    const result = (await response.json()) as Qwen3TranscribeResponse;
    return {
      text: result.text.trim(),
      duration: result.duration ?? 0,
    };
  }
}
