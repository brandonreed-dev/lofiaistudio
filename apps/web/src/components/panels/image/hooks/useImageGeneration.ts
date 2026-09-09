import { useCallback } from 'react';
import type { ImageGenerationParams } from '@lofiaistudio/shared';
import { ApiError } from '@/lib/api';
import { generateImage, runImageWorkflow } from '@/lib/services/imageService';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Image generation actions. All network I/O goes through
 * `lib/services/imageService` (JSON contract). `isGenerating` lives in the
 * store so the action card and gallery can read it without prop drilling.
 */
export function useImageGeneration() {
  const prompt = useImageStore((s) => s.prompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const params = useImageStore((s) => s.params);
  const mode = useImageStore((s) => s.mode);
  const referenceImage = useImageStore((s) => s.referenceImage);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const setIsGenerating = useImageStore((s) => s.setIsGenerating);
  const addImages = useImageStore((s) => s.addImages);
  const selectedWorkflowId = useImageStore((s) => s.selectedWorkflowId);
  const workflowOverrides = useImageStore((s) => s.workflowOverrides);
  const selectedImageModel = useModelStore((s) => s.selectedModel.image);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(async () => {
    if (!prompt.trim() || isGenerating || !selectedImageModel) return;
    if (mode === 'image-to-image' && !referenceImage) {
      pushToast('Please upload a reference image for image-to-image mode');
      return;
    }
    setIsGenerating(true);
    try {
      let urls: string[];
      let seeds: number[];

      if (selectedWorkflowId) {
        const input: Record<string, unknown> = {
          prompt,
          negativePrompt: negativePrompt || null,
          params: { ...params } as ImageGenerationParams,
          ...workflowOverrides,
        };
        if (mode === 'image-to-image' && referenceImage) input.referenceImage = referenceImage;
        const run = await runImageWorkflow({ workflowId: selectedWorkflowId, input });
        if (!run.output?.images) {
          pushToast('Workflow completed but produced no images');
          return;
        }
        urls = run.output.images;
        seeds = run.output.seeds ?? [];
      } else {
        const result = await generateImage({
          modelId: selectedImageModel,
          prompt,
          negativePrompt: negativePrompt || null,
          params,
          referenceImage: mode === 'image-to-image' ? referenceImage : null,
        });
        urls = result.images;
        seeds = result.seeds ?? [];
      }

      const newImages: GeneratedImage[] = urls.map((url, index) => ({
        id: crypto.randomUUID(),
        url,
        prompt,
        negativePrompt,
        params: { ...params },
        modelId: selectedImageModel,
        timestamp: new Date(),
        seed: seeds[index],
      }));
      addImages(newImages);
    } catch (error) {
      console.error('Failed to generate image:', error);
      pushToast(
        error instanceof ApiError
          ? error.message
          : 'Failed to generate image. Make sure ComfyUI is running.'
      );
    } finally {
      setIsGenerating(false);
    }
  }, [prompt, negativePrompt, params, mode, referenceImage, isGenerating, selectedImageModel, selectedWorkflowId, workflowOverrides, addImages, setIsGenerating, pushToast]);

  return { generate };
}
