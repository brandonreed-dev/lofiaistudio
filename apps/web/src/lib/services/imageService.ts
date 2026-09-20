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

export interface WorkflowImageRunResult {
  output?: {
    images?: string[];
    seeds?: number[];
  };
}

/** A saved ComfyUI workflow usable for image generation (server `ComfyWorkflowInfo`). */
export interface ComfyWorkflowInfo {
  id: string;
  name: string;
  source: 'studio' | 'comfyui';
  format: 'api' | 'ui' | 'unknown';
  nodeCount: number;
  updatedAt: string;
}

/** Lists the saved ComfyUI workflows (Studio-managed + ComfyUI-native). */
export async function fetchComfyWorkflows(): Promise<ComfyWorkflowInfo[]> {
  return api<ComfyWorkflowInfo[]>('/api/image/workflows');
}

/** Imports a ComfyUI workflow (API or UI format JSON object) into the Studio library. */
export async function importComfyWorkflow(name: string, workflow: unknown): Promise<ComfyWorkflowInfo> {
  return api<ComfyWorkflowInfo>('/api/image/workflows', {
    method: 'POST',
    body: JSON.stringify({ name, workflow }),
  });
}

/** Deletes a Studio-managed ComfyUI workflow (ComfyUI-native ones are read-only). */
export async function deleteComfyWorkflow(id: string): Promise<void> {
  await api(`/api/image/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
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

/** Runs a saved orchestration workflow and returns its run record.
 * @deprecated The Image panel now runs ComfyUI workflows via
 * `params.workflowId` (see `fetchComfyWorkflows`). Kept for the legacy
 * Skills/Workflows orchestration path.
 */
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
