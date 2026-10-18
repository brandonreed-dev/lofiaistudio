import { useCallback } from 'react';
import { applyPatch, defined } from '@lofiaistudio/shared';
import { generateModel3D } from '@/lib/services/model3dService';
import { ApiError } from '@/lib/api';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/** Per-run overrides, so "Make variation" can re-run with a fresh seed. */
export interface Model3DGenerateOverrides {
  prompt?: string;
  seed?: number;
}

/**
 * 3D generation action. All network I/O goes through
 * `lib/services/model3dService` (JSON contract, including the selected 3D model,
 * its runtime and any saved ComfyUI workflow). `isGenerating` lives in the store;
 * the selected model comes from `useModelStore.selectedModel['3d']`.
 *
 * `overrides` exist because a caller that changes the prompt or the seed *and*
 * calls `generate()` in the same tick would otherwise read the pre-change store
 * value out of this callback's closure — the variation flow does exactly that.
 */
export function useModel3DGeneration() {
  const prompt = useModel3DStore((s) => s.prompt);
  const negativePrompt = useModel3DStore((s) => s.negativePrompt);
  const params = useModel3DStore((s) => s.params);
  const referenceImage = useModel3DStore((s) => s.referenceImage);
  const selectedWorkflowId = useModel3DStore((s) => s.selectedWorkflowId);
  const isGenerating = useModel3DStore((s) => s.isGenerating);
  const setIsGenerating = useModel3DStore((s) => s.setIsGenerating);
  const addModels = useModel3DStore((s) => s.addModels);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const selectedProvider = useModelStore((s) => s.selectedProvider['3d']);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(
    async (overrides: Model3DGenerateOverrides = {}) => {
      const effectivePrompt = overrides.prompt ?? prompt;
      const effectiveParams = overrides.seed === undefined ? params : { ...params, seed: overrides.seed };
      if (!effectivePrompt.trim() || isGenerating || !selectedModelId) return;
      setIsGenerating(true);
      try {
        // Saved ComfyUI workflows only apply to ComfyUI; other runtimes run their
        // own built-in graph.
        const workflowId = selectedProvider === 'comfyui' ? selectedWorkflowId || undefined : undefined;
        const result = await generateModel3D({
          modelId: selectedModelId,
          prompt: effectivePrompt,
          negativePrompt: negativePrompt || null,
          params: applyPatch(effectiveParams, { workflowId }),
          referenceImage,
          provider: selectedProvider,
        });
        const newModels: GeneratedModel3D[] = result.modelFiles.map((url, index) => ({
          id: crypto.randomUUID(),
          url,
          prompt: effectivePrompt,
          ...defined('negativePrompt', negativePrompt || undefined),
          params: { ...effectiveParams },
          modelId: selectedModelId,
          timestamp: new Date(),
          ...defined('seed', result.seeds[index]),
          // Recorded, not inferred: the details panel reads this rather than
          // whatever is attached to the composer when it is opened.
          ...(referenceImage ? { usedReference: true } : {}),
        }));
        addModels(newModels);
        // The newest model is what the viewport shows.
        setSelectedModel(newModels[0] ?? null);
        pushToast(`Generated ${newModels.length} 3D model${newModels.length === 1 ? '' : 's'}.`);
      } catch (error) {
        console.error('3D generation failed:', error);
        pushToast(
          error instanceof ApiError
            ? error.message
            : 'Failed to generate a 3D model. Make sure the 3D runtime is connected.',
        );
      } finally {
        setIsGenerating(false);
      }
    },
    [
      prompt,
      negativePrompt,
      params,
      referenceImage,
      selectedWorkflowId,
      isGenerating,
      selectedModelId,
      selectedProvider,
      addModels,
      setSelectedModel,
      setIsGenerating,
      pushToast,
    ],
  );

  return { generate };
}
