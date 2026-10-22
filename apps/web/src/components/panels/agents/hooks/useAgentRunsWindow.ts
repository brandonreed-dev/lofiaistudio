import { useMemo } from 'react';
import type { AgentRun } from '@lofiaistudio/shared';
import { useAgentRuns } from '@/lib/queries/agentRuns';
import { RUN_WINDOW_DAYS, runWindowStart, windowDayKeys } from '../agentHelpers';

/**
 * The panel's one runs read.
 *
 * A **single request** covers both the window and the window before it, and every
 * figure — the KPIs, the per-card stats, the chart, the run list — is derived from
 * those rows. That is what keeps the counts and the list in agreement, and why a
 * filter click costs no request (the Activity panel's rule).
 *
 * Polling is self-managing: the query polls at 5 s only while the rows it already has
 * include a `running` run, and stops as soon as none does. There is no agent-run push
 * frame, and a panel that polled unconditionally would ask for a list that cannot have
 * changed.
 */
export interface AgentRunsWindow {
  /** Every loaded run, newest first. */
  all: AgentRun[];
  /** Runs inside the current window. */
  current: AgentRun[];
  /** Runs in the equal-length window immediately before it, for the deltas. */
  previous: AgentRun[];
  /** Runs in flight right now — never windowed, so a long run cannot fall out of it. */
  running: AgentRun[];
  /** The local day keys the series are bucketed by, oldest first. */
  dayKeys: string[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

export function useAgentRunsWindow(): AgentRunsWindow {
  // Two windows in one read, so a delta can be computed without a second request.
  const now = useMemo(() => new Date(), []);
  const from = useMemo(() => runWindowStart(now, RUN_WINDOW_DAYS * 2), [now]);
  const currentFrom = useMemo(() => runWindowStart(now, RUN_WINDOW_DAYS), [now]);
  const dayKeys = useMemo(() => windowDayKeys(now, RUN_WINDOW_DAYS), [now]);

  const query = useAgentRuns({ from, limit: 1000 }, { live: (runs) => runs.some((run) => run.status === 'running') });
  const all = useMemo(() => query.data ?? [], [query.data]);

  return useMemo(() => {
    const current: AgentRun[] = [];
    const previous: AgentRun[] = [];
    const running: AgentRun[] = [];
    for (const run of all) {
      if (run.status === 'running') running.push(run);
      if (run.startedAt >= currentFrom) current.push(run);
      else previous.push(run);
    }
    return {
      all,
      current,
      previous,
      running,
      dayKeys,
      isLoading: query.isLoading,
      isError: query.isError,
      refetch: () => void query.refetch(),
    };
  }, [all, currentFrom, dayKeys, query]);
}
