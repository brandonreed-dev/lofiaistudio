import { useCallback } from 'react';
import { generateVideo } from '@/lib/services/videoService';
import { ApiError } from '@/lib/api';
import { useVideoStore } from '@/stores/videoStore';
import { useModelStore } from '@/stores';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/**
 * Video generation action. All network I/O goes through
 * `lib/services/videoService` (JSON contract, includes the selected video
 * model — which the previous implementation never sent). `isGenerating`
 * lives in the store.
 */
export function useVideoGeneration() {
  const prompt = useVideoStore((s) => s.prompt);
  const negativePrompt = useVideoStore((s) => s.negativePrompt);
  const params = useVideoStore((s) => s.params);
  const isGenerating = useVideoStore((s) => s.isGenerating);
  const setIsGenerating = useVideoStore((s) => s.setIsGenerating);
  const addVideo = useVideoStore((s) => s.addVideo);
  const setPrompt = useVideoStore((s) => s.setPrompt);
  const selectedVideoModel = useModelStore((s) => s.selectedModel.video);
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const generate = useCallback(async () => {
    if (!prompt.trim() || isGenerating || !selectedVideoModel) return;
    setIsGenerating(true);
    try {
      const result = await generateVideo({
        modelId: selectedVideoModel,
        prompt,
        negativePrompt: negativePrompt || null,
        params,
      });
      addVideo({
        id: crypto.randomUUID(),
        url: result.videoFile,
        prompt,
        negativePrompt,
        params: { ...params },
        modelId: selectedVideoModel,
        duration: result.duration || 0,
        timestamp: new Date(),
        frames: result.frames || 0,
      });
      setPrompt('');
    } catch (error) {
      console.error('Video generation error:', error);
      pushToast(
        error instanceof ApiError
          ? error.message
          : 'Failed to generate video. Make sure the video runtime is connected.'
      );
    } finally {
      setIsGenerating(false);
    }
  }, [prompt, negativePrompt, params, isGenerating, selectedVideoModel, addVideo, setPrompt, setIsGenerating, pushToast]);

  return { generate };
}
