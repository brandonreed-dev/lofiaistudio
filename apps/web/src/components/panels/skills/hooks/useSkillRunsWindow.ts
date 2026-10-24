import { useMemo } from 'react';
import type { SkillRun } from '@lofiaistudio/shared';
import { useSkillRuns } from '@/lib/queries/skillRuns';
import { runWindowStart, windowDayKeys } from '@/lib/windowRange';
import { RUN_WINDOW_DAYS } from '../skillHelpers';

/**
 * The panel's one runs read.
 *
 * A **single request** covers both the window and the window before it, and every figure — the
 * KPIs, the per-skill stats, the sparklines, the category totals — is derived from those rows.
 * That is what keeps the counts and the list in agreement, and why a filter click costs no
 * request (the Activity and Agents panels' rule).
 *
 * There is no `running` list and no polling: a skill run row is written when the work finishes,
 * so there is never an open row to watch.
 */
export interface SkillRunsWindow {
  /** Every loaded run, newest first. */
  all: SkillRun[];
  /** Runs inside the current window. */
  current: SkillRun[];
  /** Runs in the equal-length window immediately before it, for the deltas. */
  previous: SkillRun[];
  /** The local day keys the series are bucketed by, oldest first. */
  dayKeys: string[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
}

export function useSkillRunsWindow(): SkillRunsWindow {
  const now = useMemo(() => new Date(), []);
  const from = useMemo(() => runWindowStart(now, RUN_WINDOW_DAYS * 2), [now]);
  const currentFrom = useMemo(() => runWindowStart(now, RUN_WINDOW_DAYS), [now]);
  const dayKeys = useMemo(() => windowDayKeys(now, RUN_WINDOW_DAYS), [now]);

  const query = useSkillRuns({ from, limit: 1000 });
  const all = useMemo(() => query.data ?? [], [query.data]);

  return useMemo(() => {
    const current: SkillRun[] = [];
    const previous: SkillRun[] = [];
    for (const run of all) {
      if (run.startedAt >= currentFrom) current.push(run);
      else previous.push(run);
    }
    return {
      all,
      current,
      previous,
      dayKeys,
      isLoading: query.isLoading,
      isError: query.isError,
      refetch: () => void query.refetch(),
    };
  }, [all, currentFrom, dayKeys, query]);
}
