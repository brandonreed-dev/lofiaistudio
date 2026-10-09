import type { Model3DGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * 3D model network layer for the model3d panel. Uses the JSON contract of the
 * server routes (`POST /api/3d/text-to-3d`, `POST /api/3d/image-to-3d`) and
 * the ComfyUI workflow library (`GET/POST /api/3d/workflows`).
 */

export interface Model3DGenerationResult {
  modelFiles: string[];
  seeds: number[];
}

/** Generates a 3D model; routes to the img23d endpoint when a reference image is present. */
export async function generateModel3D(options: {
  modelId: string;
  prompt: string;
  negativePrompt?: string | null;
  params: Model3DGenerationParams;
  referenceImage?: string | null;
}): Promise<Model3DGenerationResult> {
  const { modelId, prompt, negativePrompt, params, referenceImage } = options;
  const body: Record<string, unknown> = {
    modelId,
    prompt,
    negativePrompt: negativePrompt || null,
    params,
  };
  if (referenceImage) body.referenceImage = referenceImage;

  return api<Model3DGenerationResult>(referenceImage ? '/api/3d/image-to-3d' : '/api/3d/text-to-3d', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
