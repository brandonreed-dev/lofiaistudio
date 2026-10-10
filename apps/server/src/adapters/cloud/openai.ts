import type { CloudProvider, Modality, ImageGenerationParams } from '@lofiaistudio/shared';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import { audioDataToBuffer } from '../wav.js';

/**
 * OpenAI.
 *
 * Chat, the catalog and streaming come from the OpenAI-compatible base; this file adds
 * the two modalities OpenAI has beyond text — images and audio.
 *
 * The catalog needs its own filter: `/models` lists embeddings, moderation, audio and
 * image models alongside chat completions, and the panel's model picker should only
 * offer the ones that can actually chat.
 */
const NON_CHAT_MODEL_HINTS = [
  'embedding',
  'whisper',
  'tts',
  'dall-e',
  'moderation',
  'davinci',
  'babbage',
  'audio',
  'realtime',
  'image',
  'search',
];

export class OpenAIAdapter extends OpenAICompatibleAdapter {
  readonly provider: CloudProvider = 'openai';
  readonly name = 'OpenAI';
  override readonly supportedModalities: Modality[] = ['text', 'image', 'audio'];

  constructor(apiKey: string, baseUrl = 'https://api.openai.com/v1') {
    super(apiKey, baseUrl);
  }

  /** Keep only ids that look like chat completion models. */
  protected override catalogFilter(id: string): boolean {
    return !NON_CHAT_MODEL_HINTS.some((hint) => id.includes(hint));
  }

  async textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    const body: Record<string, unknown> = {
      model: modelId || 'dall-e-3',
      prompt,
      n: params.batchSize ?? 1,
      size: `${params.width ?? 1024}x${params.height ?? 1024}`,
    };

    if (negativePrompt) body.negative_prompt = negativePrompt;

    const response = await fetch(`${this.baseUrl}/images/generations`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI Image API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as { data?: Array<{ url?: string; b64_json?: string }> };
    const images: string[] = data.data?.map((item) => item.url ?? item.b64_json ?? '') ?? [];
    return { images, seeds: [] };
  }

  /**
   * Speech-to-text (Whisper).
   *
   * The panel sends a data URL; this API wants multipart form data, so the payload is
   * decoded and posted as a file.
   */
  async transcribe(
    modelId: string,
    audioData: string,
    params: { language?: string; translate?: boolean },
  ): Promise<{ text: string }> {
    const form = new FormData();
    form.append('file', new Blob([audioDataToBuffer(audioData)], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', modelId || 'whisper-1');
    if (params.language && params.language !== 'auto') form.append('language', params.language);

    const endpoint = params.translate ? 'translations' : 'transcriptions';
    const response = await fetch(`${this.baseUrl}/audio/${endpoint}`, {
      method: 'POST',
      // No Content-Type: the runtime sets the multipart boundary.
      headers: this.headers(false),
      body: form,
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI Audio API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as { text?: string };
    return { text: data.text ?? '' };
  }

  /**
   * Text-to-speech.
   *
   * Returns a data URL, which is the shape the local engines produce too, so the panel
   * renders cloud and local audio the same way.
   */
  async synthesize(
    modelId: string,
    text: string,
    params: { speed?: number; pitch?: number; outputFormat?: string; voice?: string },
  ): Promise<{ audioData: string }> {
    const format = ['mp3', 'opus', 'aac', 'flac', 'wav', 'pcm'].includes(params.outputFormat ?? '')
      ? (params.outputFormat as string)
      : 'wav';

    const response = await fetch(`${this.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model: modelId || 'tts-1',
        input: text,
        voice: params.voice || 'alloy',
        response_format: format,
        speed: params.speed ?? 1,
      }),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI Speech API error (${response.status}): ${error}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    return { audioData: `data:audio/${format};base64,${buffer.toString('base64')}` };
  }
}
