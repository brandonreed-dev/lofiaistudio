import type { ImageGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Image network layer for the image panel. Uses the JSON contract of the
 * server routes (`POST /api/image/text-to-image`, `POST /api/image/image-to-image`,
 * `POST /api/workflows/:id/run`) — keeps `fetch`/`api` calls out of components.
 */

export interface ImageGenerationResult {
  images: string[];
  seeds: number[];
}

export interface WorkflowImageRunResult {
  output?: {
    images?: string[];
    seeds?: number[];
  };
}

/** Generates images; routes to the img2img endpoint when a reference image is present. */
export async function generateImage(options: {
  modelId: string;
  prompt: string;
  negativePrompt?: string | null;
  params: ImageGenerationParams;
  referenceImage?: string | null;
}): Promise<ImageGenerationResult> {
  const { modelId, prompt, negativePrompt, params, referenceImage } = options;
  const body: Record<string, unknown> = {
    modelId,
    prompt,
    negativePrompt: negativePrompt || null,
    params,
  };
  if (referenceImage) body.referenceImage = referenceImage;

  return api<ImageGenerationResult>(referenceImage ? '/api/image/image-to-image' : '/api/image/text-to-image', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** Runs a saved workflow and returns its run record. */
export async function runImageWorkflow(options: {
  workflowId: string;
  trigger?: string;
  input: Record<string, unknown>;
}): Promise<WorkflowImageRunResult> {
  return api<WorkflowImageRunResult>(`/api/workflows/${options.workflowId}/run`, {
    method: 'POST',
    body: JSON.stringify({
      trigger: options.trigger ?? 'manual',
      input: options.input,
    }),
  });
}
