import { useCallback } from 'react';
import { applyPatch, defined } from '@lofiaistudio/shared';
import { generateVideo } from '@/lib/services/videoService';
import { ApiError } from '@/lib/api';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Video generation action. All network I/O goes through
 * `lib/services/videoService` (JSON contract, includes the selected video
 * model and ComfyUI workflow). `isGenerating` lives in the store; the selected
 * model comes from `useModelStore.selectedModel['video']`.
 */
export function useVideoGeneration() {
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const referenceImage = useVideoStore((s) => s.referenceImage);
  const selectedWorkflowId = useVideoStore((s) => s.selectedWorkflowId);
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const setIsGenerating = useVideoStore((s) => s.setIsGenerating);
  const addVideo = useVideoStore((s) => s.addVideo);
  const setPrompt = useVideoStore((s) => s.setPrompt);
  const setViewMode = useVideoStore((s) => s.setViewMode);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);
  const selectedProvider = useModelStore((s) => s.selectedProvider.video);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(async () => {
    if (!prompt.trim() || isGenerating || !selectedVideoModel) return;
    setIsGenerating(true);
    try {
      // Saved ComfyUI workflows only apply to ComfyUI; other runtimes run
      // their own built-in graph.
      const workflowId = selectedProvider === 'comfyui' ? selectedWorkflowId || undefined : undefined;
      const result = await generateVideo({
        modelId: selectedVideoModel,
        prompt,
        negativePrompt: negativePrompt || null,
        params: applyPatch(params, { workflowId }),
        referenceImage,
        provider: selectedProvider,
      });
      addVideo({
        id: crypto.randomUUID(),
        url: result.videoFile,
        prompt,
        ...defined('negativePrompt', negativePrompt),
        params: { ...params },
        modelId: selectedVideoModel,
        duration: result.duration || 0,
        timestamp: new Date(),
        frames: result.frames || 0,
      });
      setViewMode('grid');
      pushToast(
        `Generated a ${result.frames || 0}-frame video${result.duration ? ` (${result.duration.toFixed(1)}s)` : ''}.`,
      );
      setPrompt('');
    } catch (error) {
      console.error('Video generation error:', error);
      pushToast(
        error instanceof ApiError
          ? error.message
          : 'Failed to generate video. Make sure the video runtime is connected.',
      );
    } finally {
      setIsGenerating(false);
    }
  }, [
    prompt,
    negativePrompt,
    params,
    referenceImage,
    selectedWorkflowId,
    isGenerating,
    selectedVideoModel,
    addVideo,
    setPrompt,
    setViewMode,
    setIsGenerating,
    pushToast,
  ]);

  return { generate };
}
