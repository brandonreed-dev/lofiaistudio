import { useEffect } from 'react';
import { useModelStore } from '@/stores';
import { useModel3DStore } from '@/stores/model3dStore';

/**
 * Panel-level 3D model catalog wiring: keeps the 3D model list and the
 * ComfyUI workflow library fresh.
 * `fetchModels` auto-selects the first available model, so generation and the
 * model selector read `selectedModel['3d']` directly.
 */
export function useModel3DCatalog() {
  const fetchModels = useModelStore((s) => s.fetchModels);
  const fetchWorkflows = useModel3DStore((s) => s.fetchWorkflows);

  useEffect(() => {
    void fetchModels('3d');
  }, [fetchModels]);

  useEffect(() => {
    void fetchWorkflows();
  }, [fetchWorkflows]);
}
