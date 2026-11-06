import { useQuery } from '@tanstack/react-query';
import type { ProjectNodeStatus, ProjectStatusReport } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';

/**
 * The project canvas's live state.
 *
 * `GET /api/projects/:id/status` answers one row per node, each either measured or `declared`, plus the
 * checkout's git facts when there is one to read. It is a **separate query from the project itself**: the
 * graph is a document the user edits (and saves), while this is a measurement that changes without the
 * document changing — putting them in one cache entry would make a save invalidate a reading it does not
 * affect, and a reading look like an edit.
 *
 * No polling: nothing in this build pushes node state, and a 30-second timer would spend a `git`
 * invocation per project per half-minute to tell a user something that has not moved. The run bar's own
 * refresh button re-reads it, which is a cost the user asked for.
 */
export const projectKeys = {
  status: (projectId: string) => ['project-status', projectId] as const,
};

export function useProjectStatus(projectId: string | undefined) {
  return useQuery({
    queryKey: projectKeys.status(projectId ?? ''),
    queryFn: () => api<ProjectStatusReport>(`/api/projects/${encodeURIComponent(projectId ?? '')}/status`),
    enabled: Boolean(projectId),
    // A project that was just opened should show its graph immediately rather than a skeleton over every
    // node; `declared` is the honest default while the first read is in flight.
    staleTime: 15_000,
  });
}

/** The row for one node, or `undefined` before the first read (or for a node just added). */
export function nodeStatusFrom(report: ProjectStatusReport | undefined, nodeId: string): ProjectNodeStatus | undefined {
  return report?.nodes.find((node) => node.nodeId === nodeId);
}

export interface StackRunResult {
  environment: string;
  started: Array<{ service: string; status?: Record<string, unknown>; error?: string }>;
  skipped: Array<{ nodeId: string; label: string; reason: string }>;
}

/**
 * Start the services an environment declares (`POST /api/projects/:id/stack/run`).
 *
 * The server refuses with a **reason** when nothing in that environment names a supervised runtime, and the
 * refusal is thrown so the caller can show it: an empty success would be the one outcome this button must
 * never produce.
 */
export async function runProjectStack(projectId: string, environment: string): Promise<StackRunResult> {
  const result = await api<StackRunResult>(`/api/projects/${encodeURIComponent(projectId)}/stack/run`, {
    method: 'POST',
    body: JSON.stringify({ environment }),
  });
  // The processes' state changed, so the status reading is stale by definition.
  void queryClient.invalidateQueries({ queryKey: projectKeys.status(projectId) });
  return result;
}
