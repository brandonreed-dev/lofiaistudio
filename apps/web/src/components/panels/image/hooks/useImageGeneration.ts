import { useCallback } from 'react';
import { ApiError } from '@/lib/api';
import { generateImage } from '@/lib/services/imageService';
import { useImageStore, type GeneratedImage } from '@/stores/imageStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Image generation action. All network I/O goes through
 * `lib/services/imageService` (JSON contract). `isGenerating` lives in the
 * store; the selected image model comes from `useModelStore.selectedModel['image']`.
 */
export function useImageGeneration() {
  const prompt = useImageStore((s) => s.prompt);
  const negativePrompt = useImageStore((s) => s.negativePrompt);
  const params = useImageStore((s) => s.params);
  const mode = useImageStore((s) => s.mode);
  const referenceImage = useImageStore((s) => s.referenceImage);
  const selectedWorkflowId = useImageStore((s) => s.selectedWorkflowId);
  const isGenerating = useImageStore((s) => s.isGenerating);
  const setIsGenerating = useImageStore((s) => s.setIsGenerating);
  const addImages = useImageStore((s) => s.addImages);
  const setSelectedImage = useImageStore((s) => s.setSelectedImage);
  const setSelectedHistoryImage = useImageStore((s) => s.setSelectedHistoryImage);
  const setViewMode = useImageStore((s) => s.setViewMode);
  const selectedImageModel = useModelStore((s) => s.selectedModel.image);
  const selectedProvider = useModelStore((s) => s.selectedProvider.image);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(async () => {
    if (!prompt.trim() || isGenerating || !selectedImageModel) return;
    if (mode === 'image-to-image' && !referenceImage) {
      pushToast('Please upload a reference image for image-to-image mode');
      return;
    }
    setIsGenerating(true);
    try {
      // Saved ComfyUI workflows only apply to ComfyUI; other runtimes run
      // their own built-in graph.
      const workflowId = selectedProvider === 'comfyui' ? selectedWorkflowId || undefined : undefined;
      const result = await generateImage({
        modelId: selectedImageModel,
        prompt,
        negativePrompt: negativePrompt || null,
        params: { ...params, workflowId },
        referenceImage: mode === 'image-to-image' ? referenceImage : null,
        provider: selectedProvider,
      });
      const urls = result.images;
      const seeds = result.seeds ?? [];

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
      setSelectedImage(newImages[0] ?? null);
      setSelectedHistoryImage(newImages[0] ?? null);
      setViewMode('grid');
      pushToast(`Generated ${newImages.length} image${newImages.length === 1 ? '' : 's'}.`);
    } catch (error) {
      console.error('Failed to generate image:', error);
      pushToast(
        error instanceof ApiError
          ? error.message
          : `Failed to generate image. Make sure the ${selectedProvider ?? 'selected'} runtime is running.`
      );
    } finally {
      setIsGenerating(false);
    }
  }, [prompt, negativePrompt, params, mode, referenceImage, selectedWorkflowId, isGenerating, selectedImageModel, selectedProvider, addImages, setSelectedImage, setSelectedHistoryImage, setViewMode, setIsGenerating, pushToast]);

  return { generate };
}
