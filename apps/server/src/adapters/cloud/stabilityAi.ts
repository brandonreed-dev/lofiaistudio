import type { CloudProvider, ImageGenerationParams, Modality } from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';

/**
 * Stability AI — text-to-image through the REST v2beta `stable-image/generate` surface.
 *
 * The provider has no chat endpoint, so `chat`/`complete` refuse in words rather than
 * pretending: a video or text request routed here by mistake gets "does not support text
 * generation", the same shape the other modality-specific adapters use.
 *
 * The request is `multipart/form-data` with an `Accept: application/json` header, which returns
 * the image as base64 **and** the seed it used — the raw-bytes mode (`Accept: image/*`) would
 * lose the seed, and the Image panel's metadata row shows it.
 */
export class StabilityAiAdapter implements CloudAdapter {
  readonly provider: CloudProvider = 'stability-ai';
  readonly name = 'Stability AI';
  readonly supportedModalities: Modality[] = ['image'];

  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(apiKey: string, baseUrl = 'https://api.stability.ai') {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  /** `/v1/user/account` answers 200 for a valid key and 401 for a bad one. */
  async validateConnection(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/v1/user/account`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Which generate service a model id names.
   *
   * Three services, same payload, different quality and credit cost (core 3, sd3 6, ultra 8).
   * Anything unrecognised takes `core` — the cheapest service is the right default for a run
   * whose model id the catalogue could not confirm.
   */
  private serviceFor(modelId: string): 'core' | 'sd3' | 'ultra' {
    const id = modelId.toLowerCase();
    if (id.includes('ultra')) return 'ultra';
    if (id.includes('sd3')) return 'sd3';
    return 'core';
  }

  async textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }> {
    const form = new FormData();
    form.append('prompt', prompt);
    if (negativePrompt) form.append('negative_prompt', negativePrompt);
    // The service is fixed at one megapixel, so a width/height pair becomes an aspect ratio
    // rather than a size. Leaving it out lets Stability pick 1:1.
    if (params.width && params.height) form.append('aspect_ratio', `${params.width}:${params.height}`);
    if (typeof params.seed === 'number') form.append('seed', String(params.seed));
    form.append('output_format', 'png');

    const response = await fetch(`${this.baseUrl}/v2beta/stable-image/generate/${this.serviceFor(modelId)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
      },
      body: form,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Stability AI error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as { image?: string; seed?: number };
    if (!data.image) throw new Error('Stability AI returned no image.');
    return {
      images: [`data:image/png;base64,${data.image}`],
      seeds: typeof data.seed === 'number' ? [data.seed] : [],
    };
  }

  async chat(): Promise<string> {
    throw new Error('Stability AI does not support text generation.');
  }

  async complete(): Promise<string> {
    throw new Error('Stability AI does not support text generation.');
  }
}
