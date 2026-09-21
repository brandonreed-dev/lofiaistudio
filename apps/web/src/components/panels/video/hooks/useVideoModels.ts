import { useEffect } from 'react';
import { useModelStore } from '@/stores';
import { useVideoStore } from '@/stores/videoStore';

/**
 * Panel-level video model catalog wiring: keeps the video model list and the
 * ComfyUI workflow library fresh.
 * `fetchModels` auto-selects the first available model, so generation and the
 * model selector read `selectedModel['video']` directly.
 */
export function useVideoModels() {
  const fetchModels = useModelStore((s) => s.fetchModels);
  const fetchWorkflows = useVideoStore((s) => s.fetchWorkflows);

  useEffect(() => {
    void fetchModels('video');
  }, [fetchModels]);

  useEffect(() => {
    void fetchWorkflows();
  }, [fetchWorkflows]);
}
