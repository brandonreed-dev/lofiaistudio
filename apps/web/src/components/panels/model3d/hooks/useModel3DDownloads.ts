import type { GeneratedModel3D } from '@/stores/model3dStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { downloadUrl } from '@/lib/services/downloadFile';
import { model3dFilename } from '../model3dPromptHelpers';

/** Saves a generated mesh through the one download seam (native share in the shell). */
export function downloadModel3D(url: string, filename: string): void {
  void downloadUrl(studioMediaUrl(getStudioOrigin(), url), filename).catch((error) => {
    console.error('Failed to download 3D model:', error);
  });
}

/**
 * Downloads a set of meshes sequentially, reporting how many were requested — a
 * batch of ten otherwise looks like nothing happened.
 */
export async function batchDownloadModel3Ds(
  models: Pick<GeneratedModel3D, 'id' | 'prompt' | 'url' | 'params'>[],
  pushToast?: (message: string) => void,
): Promise<void> {
  if (models.length === 0) return;
  for (const model of models) {
    if (model.url) downloadModel3D(model.url, model3dFilename(model));
  }
  pushToast?.(`Downloading ${models.length} model${models.length === 1 ? '' : 's'}`);
}
