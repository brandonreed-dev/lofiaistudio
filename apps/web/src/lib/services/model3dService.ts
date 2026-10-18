import type { Model3DGenerationParams, ProviderId } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * 3D model network layer for the model3d panel. Uses the JSON contract of the
 * server routes (`POST /api/3d/text-to-3D`, `POST /api/3d/image-to-3d`) and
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
  /**
   * The runtime to resolve the model on. The panel always sends the provider
   * picked in the parameters rail, so a model id that exists on more than one
   * runtime can never resolve ambiguously (the route forwards it to
   * `findModel(modelId, '3d', runtime)`).
   */
  provider?: ProviderId | null;
}): Promise<Model3DGenerationResult> {
  const { modelId, prompt, negativePrompt, params, referenceImage, provider } = options;
  const body: Record<string, unknown> = {
    modelId,
    prompt,
    negativePrompt: negativePrompt || null,
    params,
    ...defined('runtime', provider ?? undefined),
  };
  if (referenceImage) body.referenceImage = referenceImage;

  return api<Model3DGenerationResult>(referenceImage ? '/api/3d/image-to-3d' : '/api/3d/text-to-3d', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
