import type { CloudProvider, Modality } from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';

/**
 * ElevenLabs — text-to-speech only.
 *
 * Two things differ from every other provider here, and both are the provider's own rules:
 *
 * - **The key travels in `xi-api-key`, not `Authorization: Bearer`.** Sending a bearer token
 *   gets a 401 that looks like a bad key.
 * - **A request is addressed to a voice id**, not a model: `/v1/text-to-speech/{voice_id}`. The
 *   model (`eleven_multilingual_v2`, …) is a body field. The panel's Voice control supplies the
 *   id; without one this uses Rachel, the public default voice the docs use, and says so in the
 *   error if the account no longer has it.
 *
 * `chat`/`complete` refuse in words: this adapter is listed as `audio` and a text request routed
 * to it is a wiring mistake, not an empty reply.
 */
export class ElevenLabsAdapter implements CloudAdapter {
  readonly provider: CloudProvider = 'elevenlabs';
  readonly name = 'ElevenLabs';
  readonly supportedModalities: Modality[] = ['audio'];

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(apiKey: string, baseUrl = 'https://api.elevenlabs.io') {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.headers = { 'xi-api-key': this.apiKey };
  }

  async validateConnection(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/v1/user`, { headers: this.headers });
      return response.ok;
    } catch {
      return false;
    }
  }

  async synthesize(
    modelId: string,
    text: string,
    params: { speed?: number; pitch?: number; outputFormat?: string; voice?: string },
  ): Promise<{ audioData: string }> {
    // 128 kbps MP3 is the provider's default output; the panel's format picker wins when it
    // names something ElevenLabs serves.
    const format =
      params.outputFormat && /^(mp3_|pcm_|ulaw_)/.test(params.outputFormat) ? params.outputFormat : 'mp3_44100_128';
    const voiceId = params.voice || '21m00Tcm4TlvDq8ikWAM';

    const response = await fetch(
      `${this.baseUrl}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(format)}`,
      {
        method: 'POST',
        headers: { ...this.headers, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({
          text,
          model_id: modelId || 'eleven_multilingual_v2',
          ...(params.speed !== undefined ? { voice_settings: { speed: params.speed } } : {}),
        }),
      },
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`ElevenLabs error (${response.status}): ${error}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    return { audioData: `data:audio/mpeg;base64,${buffer.toString('base64')}` };
  }

  async chat(): Promise<string> {
    throw new Error('ElevenLabs does not support text generation.');
  }

  async complete(): Promise<string> {
    throw new Error('ElevenLabs does not support text generation.');
  }
}
