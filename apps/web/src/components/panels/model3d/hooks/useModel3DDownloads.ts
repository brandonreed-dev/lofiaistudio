import type { GeneratedModel3D } from '@/stores/model3dStore';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { studioMediaUrl } from '@/lib/studioUrl';
import { model3dFilename } from '../model3dPromptHelpers';

/** Triggers a browser download for a generated mesh (resolved to the Studio in the shell). */
export function downloadModel3D(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = studioMediaUrl(getStudioOrigin(), url);
  a.download = filename;
  a.click();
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
