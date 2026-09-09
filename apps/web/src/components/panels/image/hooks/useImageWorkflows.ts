import { useMemo } from 'react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

/** Workflows from the orchestration store that contain an image model node. */
export function useImageWorkflows() {
  const workflows = useOrchestrationStore((s) => s.workflows);

  return useMemo(
    () => workflows.filter((wf) => wf.nodes.some((n) => n.type === 'model.image')),
    [workflows]
  );
}
