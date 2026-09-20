import { useEffect } from 'react';
import { useModelStore } from '@/stores';
import { useImageStore } from '@/stores/imageStore';

/**
 * Panel-level image model catalog wiring: keeps the image model list and the
 * ComfyUI workflow library fresh.
 * `fetchModels` auto-selects the first available model, so generation and the
 * model selector read `selectedModel['image']` directly.
 */
export function useImageModels() {
  const fetchModels = useModelStore((s) => s.fetchModels);
  const fetchWorkflows = useImageStore((s) => s.fetchWorkflows);

  useEffect(() => {
    void fetchModels('image');
  }, [fetchModels]);

  useEffect(() => {
    void fetchWorkflows();
  }, [fetchWorkflows]);
}
