import type { VideoGenerationParams } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Video network layer for the video panel. Uses the JSON contract of the
 * server routes (`POST /api/video/text-to-video`, `POST /api/video/image-to-video`)
 * and the ComfyUI workflow library (`GET/POST /api/video/workflows`).
 */

export interface VideoGenerationResult {
  videoFile: string;
  duration: number;
  frames: number;
}

/** A saved ComfyUI workflow usable for video generation (server `ComfyWorkflowInfo`). */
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
  return api<ComfyWorkflowInfo[]>('/api/video/workflows');
}

/** Imports a ComfyUI workflow (API or UI format JSON object) into the Studio library. */
export async function importComfyWorkflow(name: string, workflow: unknown): Promise<ComfyWorkflowInfo> {
  return api<ComfyWorkflowInfo>('/api/video/workflows', {
    method: 'POST',
    body: JSON.stringify({ name, workflow }),
  });
}

/** Deletes a Studio-managed ComfyUI workflow (ComfyUI-native ones are read-only). */
export async function deleteComfyWorkflow(id: string): Promise<void> {
  await api(`/api/video/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Generates a video; routes to the img2vid endpoint when a reference image is present. */
export async function generateVideo(options: {
  modelId: string;
  prompt: string;
  negativePrompt?: string | null;
  params: VideoGenerationParams;
  referenceImage?: string | null;
  /** Provider/runtime that owns `modelId` (e.g. 'comfyui', 'unsloth'). */
  provider?: string | null;
}): Promise<VideoGenerationResult> {
  const { modelId, prompt, negativePrompt, params, referenceImage, provider } = options;
  const body: Record<string, unknown> = {
    modelId,
    prompt,
    negativePrompt: negativePrompt || null,
    params,
  };
  if (provider) body.runtime = provider;
  if (referenceImage) body.referenceImage = referenceImage;

  return api<VideoGenerationResult>(referenceImage ? '/api/video/image-to-video' : '/api/video/text-to-video', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
