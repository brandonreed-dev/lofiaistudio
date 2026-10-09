import type { ImageGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Image network layer for the image panel. Uses the JSON contract of the
 * server routes (`POST /api/image/text-to-image`, `POST /api/image/image-to-image`) and
 * the ComfyUI workflow library (`GET/POST /api/image/workflows`).
 */

export interface ImageGenerationResult {
  images: string[];
  seeds: number[];
}

/** Generates images; routes to the img2img endpoint when a reference image is present. */
export async function generateImage(options: {
  modelId: string;
  prompt: string;
  negativePrompt?: string | null;
  params: ImageGenerationParams;
  referenceImage?: string | null;
  /** Provider/runtime that owns `modelId` (e.g. 'comfyui', 'unsloth'). */
  provider?: string | null;
}): Promise<ImageGenerationResult> {
  const { modelId, prompt, negativePrompt, params, referenceImage, provider } = options;
  const body: Record<string, unknown> = {
    modelId,
    prompt,
    negativePrompt: negativePrompt || null,
    params,
  };
  if (provider) body.runtime = provider;
  if (referenceImage) body.referenceImage = referenceImage;

  return api<ImageGenerationResult>(referenceImage ? '/api/image/image-to-image' : '/api/image/text-to-image', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
