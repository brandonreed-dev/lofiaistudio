import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SkillVersion } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Published skill versions (`GET /api/skillVersions`).
 *
 * One unfiltered read serves both consumers in the panel: the version badge beside each
 * skill in the list, and the Versions tab in the editor. A per-row request would be an N+1
 * over a collection that stays small precisely because publishing is a deliberate act.
 *
 * Versions are never pruned and never written by the panel's own list actions — publishing
 * and restoring are the only two writes, and both are mutations here so their invalidations
 * live in one place.
 */

export const skillVersionKeys = {
  all: ['skillVersions'] as const,
};

/** Every published version, grouped by skill and newest first within each. */
export function useSkillVersions() {
  return useQuery({
    queryKey: skillVersionKeys.all,
    queryFn: () => api<SkillVersion[]>('/api/skillVersions'),
  });
}

/**
 * Refresh the versions **and** the skill list after a write.
 *
 * A restore changes the skill row, so the list it appears in has to be refetched — the
 * `useDeleteLocalModel` lesson: a write that only invalidates its own collection leaves
 * another list advertising the state it just replaced.
 */
function useSkillVersionWrite<TArgs, TResult>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: skillVersionKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['collection', 'skills'] });
    },
  });
}

/** Publish the skill's current body as the next version. */
export function usePublishSkillVersion() {
  return useSkillVersionWrite(({ skillId, note }: { skillId: string; note?: string }) =>
    api<SkillVersion>(`/api/skills/${skillId}/versions`, {
      method: 'POST',
      body: JSON.stringify({ ...(note?.trim() ? { note: note.trim() } : {}) }),
    }),
  );
}

/** Put a published version back. */
export function useRestoreSkillVersion() {
  return useSkillVersionWrite(({ skillId, versionId }: { skillId: string; versionId: string }) =>
    api(`/api/skills/${skillId}/versions/${versionId}/restore`, { method: 'POST', body: JSON.stringify({}) }),
  );
}
