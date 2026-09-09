import { useEffect } from 'react';
import { useModelStore } from '@/stores';

/**
 * Panel-level image model wiring: keeps the image model catalog fresh.
 * Mount once from the panel root.
 */
export function useImageModels() {
  const selectedModel = useModelStore((s) => s.selectedModel);
  const fetchModels = useModelStore((s) => s.fetchModels);

  useEffect(() => {
    if (selectedModel) fetchModels('image');
  }, [fetchModels, selectedModel]);
}
