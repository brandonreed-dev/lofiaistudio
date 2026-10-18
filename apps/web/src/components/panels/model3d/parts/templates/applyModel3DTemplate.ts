import type { SavedModel3DConfig } from '@/stores/model3dStore';
import { useModel3DStore } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';
import { modelKeys } from '@/lib/queries/models';
import { queryClient } from '@/lib/queryClient';
import type { Model } from '@lofiaistudio/shared';

/**
 * Applies a saved 3D template to the generator: prompt / negative prompt /
 * parameters (+ the saved ComfyUI workflow, restored by
 * `loadConfigIntoGenerator`) and the saved model, so the two selections can never
 * disagree. Shared by the Templates tab, the Parameters dropdown and the details
 * panel's "Reuse settings".
 *
 * The reference image is intentionally not part of a template, so the flow
 * (text-to-3D vs image-to-3D) is decided by whatever image is attached right now.
 * A template whose model is not in the catalogue (a file opened from Storage, or a
 * checkpoint since uninstalled) leaves the selection alone rather than pointing
 * the dropdown at something the runtime does not have.
 */
export function applyModel3DTemplate(config: SavedModel3DConfig): void {
  useModel3DStore.getState().loadConfigIntoGenerator(config);
  if (!config.modelId) return;

  const models3d = queryClient.getQueryData<Model[]>(modelKeys.forModality('3d')) ?? [];
  const model = models3d.find((entry) => entry.id === config.modelId);
  if (!model) return;

  // Keep provider + model consistent: resolve the saved model's runtime so the
  // provider dropdown follows it (mirrors ModelSelectCard's selection flow).
  useModelStore.getState().selectModelForProvider('3d', model.runtime, config.modelId);
}
