import { useCallback } from 'react';
import { applyPatch, defined } from '@lofiaistudio/shared';
import { ApiError } from '@/lib/api';
import { generateImage } from '@/lib/services/imageService';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/** Per-run overrides, so "Make variation" can re-run with a fresh seed. */
export interface ImageGenerateOverrides {
  prompt?: string;
  seed?: number;
}

/**
 * Image generation action. All network I/O goes through
 * `lib/services/imageService` (JSON contract). `isGenerating` lives in the
 * store; the selected image model comes from `useModelStore.selectedModel['image']`.
 *
 * `overrides` exist because a caller that changes the prompt or the seed *and*
 * calls `generate()` in the same tick would otherwise read the pre-change store
 * value out of this callback's closure — the variation flow does exactly that.
 */
export function useImageGeneration() {
  const prompt = useImageStore((s) => s.prompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const params = useImageStore((s) => s.params);
  const referenceImage = useImageStore((s) => s.referenceImage);
  const selectedWorkflowId = useImageStore((s) => s.selectedWorkflowId);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const setIsGenerating = useImageStore((s) => s.setIsGenerating);
  const addImages = useImageStore((s) => s.addImages);
  const selectedImageModel = useModelStore((s) => s.selectedModel.image);
  const selectedProvider = useModelStore((s) => s.selectedProvider.image);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(
    async (overrides: ImageGenerateOverrides = {}) => {
      const effectivePrompt = overrides.prompt ?? prompt;
      const effectiveParams = overrides.seed === undefined ? params : { ...params, seed: overrides.seed };
      if (!effectivePrompt.trim() || isGenerating || !selectedImageModel) return;
      setIsGenerating(true);
      try {
        // Saved ComfyUI workflows only apply to ComfyUI; other runtimes run
        // their own built-in graph.
        const workflowId = selectedProvider === 'comfyui' ? selectedWorkflowId || undefined : undefined;
        const result = await generateImage({
          modelId: selectedImageModel,
          prompt: effectivePrompt,
          negativePrompt: negativePrompt || null,
          params: applyPatch(effectiveParams, { workflowId }),
          referenceImage,
          provider: selectedProvider,
        });
        const urls = result.images;
        const seeds = result.seeds ?? [];

        const newImages: GeneratedImage[] = urls.map((url, index) => ({
          id: crypto.randomUUID(),
          url,
          prompt: effectivePrompt,
          negativePrompt,
          params: { ...effectiveParams },
          modelId: selectedImageModel,
          timestamp: new Date(),
          ...defined('seed', seeds[index]),
          ...(referenceImage ? { usedReference: true } : {}),
        }));
        addImages(newImages);
        pushToast(`Generated ${newImages.length} image${newImages.length === 1 ? '' : 's'}.`);
      } catch (error) {
        console.error('Failed to generate image:', error);
        pushToast(
          error instanceof ApiError
            ? error.message
            : `Failed to generate image. Make sure the ${selectedProvider ?? 'selected'} runtime is running.`,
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
      selectedImageModel,
      selectedProvider,
      addImages,
      setIsGenerating,
      pushToast,
    ],
  );

  return { generate };
}
