import type { AudioModel, AudioParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { TtsAdapter } from './base.js';
import { Qwen3AudioAdapterBase, type Qwen3AudioConfig, type Qwen3AudioModelResponse } from './qwen3-audio.js';

interface Qwen3SynthesizeResponse {
  audio?: string;
  audioFile?: string;
  duration?: number;
  format?: 'mp3' | 'wav' | 'ogg';
}

/** Connection, catalog and lifecycle come from the base; only the direction differs. */
const CONFIG: Qwen3AudioConfig = {
  kind: 'tts',
  logScope: 'qwen3-tts',
  label: 'Qwen3 TTS',
  legacyListKey: 'ttsModels',
  defaultLanguages: ['en'],
  fallbackModel: {
    id: 'qwen3-tts',
    name: 'Qwen3 TTS',
    modality: 'audio',
    type: 'tts',
    status: 'loaded',
    runtime: 'qwen3-tts',
    languages: ['en'],
  },
};

/** Text-to-speech via the local Qwen3 audio service. */
export class Qwen3TTSAdapter extends Qwen3AudioAdapterBase implements TtsAdapter {
  readonly type = 'qwen3-tts' as const;

  constructor(endpoint: string = 'http://localhost:8001') {
    super(endpoint, CONFIG);
  }

  /** Older TTS builds advertise voices rather than models. */
  protected override voicesToModels(data: Qwen3AudioModelResponse): AudioModel[] {
    return (data.voices ?? []).map((voice) =>
      this.toAudioModel({
        id: voice.id,
        ...defined('name', voice.name),
        languages: voice.language ? [voice.language] : ['en'],
        ...defined('sampleRate', voice.sample_rate),
        ...defined('metadata', voice.metadata),
      }),
    );
  }

  async synthesize(
    modelId: string,
    text: string,
    params: AudioParams,
  ): Promise<{ audioFile: string; duration: number }> {
    const response = await fetch(`${this._endpoint}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        text,
        speed: params.speed,
        pitch: params.pitch,
        format: params.outputFormat,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Qwen3 TTS synthesis failed: HTTP ${response.status} - ${errorText}`);
    }

    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const result = (await response.json()) as Qwen3SynthesizeResponse;
      if (result.audioFile) {
        return {
          audioFile: result.audioFile,
          duration: result.duration ?? 0,
        };
      }

      if (!result.audio) {
        throw new Error('Qwen3 TTS response did not include audio data.');
      }

      const format = result.format ?? params.outputFormat ?? 'wav';
      return {
        audioFile: `data:audio/${format};base64,${result.audio}`,
        duration: result.duration ?? 0,
      };
    }

    // The service may answer with raw audio bytes instead of JSON.
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);
    const base64Audio = audioBuffer.toString('base64');
    // `audio/mpeg` is the standard MIME for MP3, so checking only for the literal
    // `mp3` used to mislabel those bytes as `data:audio/wav` in the panel.
    const format =
      contentType.includes('mp3') || contentType.includes('mpeg') ? 'mp3' : contentType.includes('ogg') ? 'ogg' : 'wav';

    return {
      audioFile: `data:audio/${format};base64,${base64Audio}`,
      duration: 0,
    };
  }
}
