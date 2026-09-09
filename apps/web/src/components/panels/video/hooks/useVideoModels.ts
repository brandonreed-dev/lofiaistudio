import { useEffect } from 'react';
import { useModelStore } from '@/stores';

/** Panel-level video model wiring: keeps the video model catalog fresh. */
export function useVideoModels() {
  const fetchModels = useModelStore((s) => s.fetchModels);

  useEffect(() => {
    fetchModels('video');
  }, [fetchModels]);
}
