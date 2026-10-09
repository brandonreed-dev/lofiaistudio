import { useMemo } from 'react';
import { useCollection } from '@/lib/queries/collections';

/** Workflows from the orchestration store that contain an image model node. */
export function useImageWorkflows() {
  const { data: workflows = [] } = useCollection('workflows');

  return useMemo(
    () => workflows.filter((wf) => wf.nodes.some((n) => n.type === 'model.image')),
    [workflows]
  );
}
