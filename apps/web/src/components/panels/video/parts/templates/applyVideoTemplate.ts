import type { SavedVideoConfig } from '@/stores/videoStore';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { modelKeys } from '@/lib/queries/models';
import { queryClient } from '@/lib/queryClient';
import type { Model } from '@lofiaistudio/shared';

/**
 * Applies a saved video template to the generator: prompt / negative prompt /
 * parameters (+ the saved ComfyUI workflow, restored by
 * `loadConfigIntoGenerator`) and the saved model, so the two selections can
 * never disagree. Shared by the Templates tab and the Parameters dropdown.
 *
 * The reference image is intentionally not part of a template, so the flow
 * (text-to-video vs image-to-video) is decided by whatever image the user has
 * attached right now.
 */
export function applyVideoTemplate(config: SavedVideoConfig): void {
  useVideoStore.getState().loadConfigIntoGenerator(config);
  if (!config.modelId) return;
  // Keep provider + model consistent: resolve the saved model's runtime so the
  // provider dropdown follows it (mirrors ModelSelectCard's selection flow).
  const modelStore = useModelStore.getState();
  const videoModels = queryClient.getQueryData<Model[]>(modelKeys.forModality('video')) ?? [];
  const model = videoModels.find((m) => m.id === config.modelId);
  modelStore.selectModelForProvider('video', model?.runtime ?? null, config.modelId);
}
