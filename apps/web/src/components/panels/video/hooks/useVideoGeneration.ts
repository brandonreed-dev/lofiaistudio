import { useCallback } from 'react';
import { applyPatch, defined } from '@lofiaistudio/shared';
import { generateVideo } from '@/lib/services/videoService';
import { ApiError } from '@/lib/api';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/** Per-run overrides, so "Make variation" can re-run with a fresh seed. */
export interface VideoGenerateOverrides {
  prompt?: string;
  seed?: number;
}

/**
 * Video generation action. All network I/O goes through
 * `lib/services/videoService` (JSON contract, includes the selected video
 * model and ComfyUI workflow). `isGenerating` lives in the store; the selected
 * model comes from `useModelStore.selectedModel['video']`.
 *
 * `overrides` exist because a caller that changes the prompt or the seed *and*
 * calls `generate()` in the same tick would otherwise read the pre-change store
 * value out of this callback's closure — the variation flow does exactly that.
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
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);
  const selectedProvider = useModelStore((s) => s.selectedProvider.video);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(
    async (overrides: VideoGenerateOverrides = {}) => {
      const effectivePrompt = overrides.prompt ?? prompt;
      const effectiveParams = overrides.seed === undefined ? params : { ...params, seed: overrides.seed };
      if (!effectivePrompt.trim() || isGenerating || !selectedVideoModel) return;
      setIsGenerating(true);
      try {
        // Saved ComfyUI workflows only apply to ComfyUI; other runtimes run
        // their own built-in graph.
        const workflowId = selectedProvider === 'comfyui' ? selectedWorkflowId || undefined : undefined;
        const result = await generateVideo({
          modelId: selectedVideoModel,
          prompt: effectivePrompt,
          negativePrompt: negativePrompt || null,
          params: applyPatch(effectiveParams, { workflowId }),
          referenceImage,
          provider: selectedProvider,
        });
        addVideo({
          id: crypto.randomUUID(),
          url: result.videoFile,
          prompt: effectivePrompt,
          ...defined('negativePrompt', negativePrompt),
          params: { ...effectiveParams },
          modelId: selectedVideoModel,
          duration: result.duration || 0,
          timestamp: new Date(),
          frames: result.frames || 0,
          // Recorded, not inferred: the lightbox's Mode row reads this rather
          // than whatever is attached to the composer when it is opened.
          ...(referenceImage ? { usedReference: true } : {}),
        });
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
    },
    [
      prompt,
      negativePrompt,
      params,
      referenceImage,
      selectedWorkflowId,
      isGenerating,
      selectedVideoModel,
      selectedProvider,
      addVideo,
      setPrompt,
      setIsGenerating,
      pushToast,
    ],
  );

  return { generate };
}
