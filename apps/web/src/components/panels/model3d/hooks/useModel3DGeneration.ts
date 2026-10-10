import { useCallback } from 'react';
import { applyPatch, defined } from '@lofiaistudio/shared';
import { generateModel3D } from '@/lib/services/model3dService';
import { ApiError } from '@/lib/api';
import { useModel3DStore, type GeneratedModel3D } from '@/stores/model3dStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * 3D generation action. All network I/O goes through
 * `lib/services/model3dService` (JSON contract). `isGenerating` lives in the
 * store; the selected 3D model comes from `useModelStore.selectedModel['3d']`.
 */
export function useModel3DGeneration() {
  const prompt = useModel3DStore((s) => s.prompt);
  const negativePrompt = useModel3DStore((s) => s.negativePrompt);
  const params = useModel3DStore((s) => s.params);
  const mode = useModel3DStore((s) => s.mode);
  const referenceImage = useModel3DStore((s) => s.referenceImage);
  const selectedWorkflowId = useModel3DStore((s) => s.selectedWorkflowId);
  const isGenerating = useModel3DStore((s) => s.isGenerating);
  const setIsGenerating = useModel3DStore((s) => s.setIsGenerating);
  const addModels = useModel3DStore((s) => s.addModels);
  const setSelectedModel = useModel3DStore((s) => s.setSelectedModel);
  const setViewMode = useModel3DStore((s) => s.setViewMode);
  const selectedModelId = useModelStore((s) => s.selectedModel['3d']);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(async () => {
    if (!prompt.trim() || isGenerating || !selectedModelId) return;
    setIsGenerating(true);
    try {
      const result = await generateModel3D({
        modelId: selectedModelId,
        prompt,
        negativePrompt: negativePrompt || null,
        params: applyPatch(params, { workflowId: selectedWorkflowId || undefined }),
        referenceImage: mode === 'image-to-3d' ? referenceImage : null,
      });
      const newModels: GeneratedModel3D[] = result.modelFiles.map((url, index) => ({
        id: crypto.randomUUID(),
        url,
        prompt,
        ...defined('negativePrompt', negativePrompt || undefined),
        params: { ...params },
        modelId: selectedModelId,
        timestamp: new Date(),
        ...defined('seed', result.seeds[index]),
      }));
      addModels(newModels);
      setSelectedModel(newModels[0] ?? null);
      setViewMode('grid');
      pushToast(`Generated ${newModels.length} 3D model${newModels.length === 1 ? '' : 's'}.`);
    } catch (error) {
      console.error('3D generation failed:', error);
      pushToast(error instanceof ApiError ? error.message : '3D generation failed');
    } finally {
      setIsGenerating(false);
    }
  }, [
    prompt,
    negativePrompt,
    params,
    mode,
    referenceImage,
    selectedWorkflowId,
    isGenerating,
    selectedModelId,
    addModels,
    setSelectedModel,
    setViewMode,
    setIsGenerating,
    pushToast,
  ]);

  return { generate };
}
