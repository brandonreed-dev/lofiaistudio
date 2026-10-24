import { useQuery, keepPreviousData } from '@tanstack/react-query';
import type { SkillRun } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Recorded skill executions (`GET /api/skillRuns`).
 *
 * Server state, so it lives in the query cache rather than a store — the same call the
 * activity log and the agent runs make. The Skills panel fetches **one window** and derives
 * every figure from it (the KPIs, the per-skill stats, the sparklines, the category totals),
 * so the counts and the list cannot disagree and a filter click costs no request.
 *
 * There is deliberately **no `live` option**: unlike an agent run, a skill run row is written
 * when the work finishes, so there is no `running` row to poll for. Polling would ask the
 * server for a list that cannot have changed.
 */

export const skillRunKeys = {
  /** `params` is folded into the key, so each filter combination caches separately. */
  list: (params: string) => ['skillRuns', params] as const,
};

/** Serialise the filters the endpoint understands (empty values dropped). */
export function skillRunSearch(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  return query.toString();
}

export interface SkillRunQueryParams {
  skillId?: string;
  /** Comma-separated statuses, matching the route. */
  status?: string;
  trigger?: string;
  from?: string;
  to?: string;
  limit?: number;
}

/** The recorded runs, newest first. */
export function useSkillRuns(params: SkillRunQueryParams = {}) {
  const search = skillRunSearch({
    skillId: params.skillId,
    status: params.status,
    trigger: params.trigger,
    from: params.from,
    to: params.to,
    limit: params.limit ? String(params.limit) : undefined,
  });

  return useQuery({
    queryKey: skillRunKeys.list(search),
    queryFn: () => api<SkillRun[]>(`/api/skillRuns${search ? `?${search}` : ''}`),
    // A window change keeps the previous rows on screen instead of blanking the KPI row and
    // the table while the new window loads.
    placeholderData: keepPreviousData,
  });
}
