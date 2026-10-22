import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import type { AgentRun } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Recorded agent work (`GET /api/agentRuns`).
 *
 * Server state, so it lives in the query cache rather than a store — the same call
 * the activity log makes. The Agents panel fetches **one window** and derives every
 * figure from it (KPIs, per-card stats, the chart, the run list), so the counts and
 * the list cannot disagree and a filter click costs no request.
 *
 * `live` polls at 5 s and is meant to be switched on only while something is
 * actually running — there is no agent-run push frame, and a panel that polled
 * unconditionally would ask the server for a list that cannot have changed.
 */

export const agentRunKeys = {
  /** `params` is folded into the key, so each filter combination caches separately. */
  list: (params: string) => ['agentRuns', params] as const,
};

/** Serialise the filters the endpoint understands (empty values dropped). */
export function agentRunSearch(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  return query.toString();
}

export interface AgentRunQueryParams {
  agentId?: string;
  /** Comma-separated statuses, matching the route. */
  status?: string;
  trigger?: string;
  from?: string;
  to?: string;
  limit?: number;
}

/** The recorded runs, newest first. */
export function useAgentRuns(
  params: AgentRunQueryParams = {},
  options: { live?: boolean | ((runs: AgentRun[]) => boolean) } = {},
) {
  const search = agentRunSearch({
    agentId: params.agentId,
    status: params.status,
    trigger: params.trigger,
    from: params.from,
    to: params.to,
    limit: params.limit ? String(params.limit) : undefined,
  });

  return useQuery({
    queryKey: agentRunKeys.list(search),
    queryFn: () => api<AgentRun[]>(`/api/agentRuns${search ? `?${search}` : ''}`),
    /**
     * `live` may be a predicate over the rows already loaded, which is how the Agents
     * panel polls only while something is running: the interval is recomputed from the
     * query's own state on every render, so no external flag has to be kept in sync.
     */
    refetchInterval: (query) => {
      const runs = (query.state.data as AgentRun[] | undefined) ?? [];
      const live = typeof options.live === 'function' ? options.live(runs) : options.live;
      return live ? 5_000 : false;
    },
    // A window change keeps the previous rows on screen instead of blanking the
    // KPI row and the chart while the new window loads.
    placeholderData: keepPreviousData,
  });
}

/**
 * Stop an in-flight run.
 *
 * The panel's Stop button is this and nothing else: the server aborts the request
 * the agent is waiting on, so a stopped run is genuinely stopped rather than
 * relabelled.
 */
export function useCancelAgentRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) =>
      api<AgentRun>(`/api/agentRuns/${runId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['agentRuns'] });
    },
  });
}
