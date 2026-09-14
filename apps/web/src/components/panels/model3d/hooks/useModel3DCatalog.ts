import { useEffect } from 'react';
import { useModelStore } from '@/stores';

/**
 * Panel-level 3D model catalog wiring: keeps the 3D model list fresh.
 * `fetchModels` auto-selects the first available model, so generation and the
 * model selector read `selectedModel['3d']` directly.
 */
export function useModel3DCatalog() {
  const fetchModels = useModelStore((s) => s.fetchModels);

  useEffect(() => {
    void fetchModels('3d');
  }, [fetchModels]);
}
