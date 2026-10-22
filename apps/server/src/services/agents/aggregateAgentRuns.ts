import type { AgentRun, AgentRunMetrics, AgentRunTotals, DashboardWindow } from '@lofiaistudio/shared';
import { dashboardBucketIndex, dashboardPreviousBucketIndex } from '@lofiaistudio/shared';

/**
 * Pure aggregation of agent runs into the Dashboard's agent block.
 *
 * The sibling of `aggregateUsage`, and kept free of repositories for the same
 * reason: the route reads `agentRunRepository.list()`, filters to the two windows
 * the shared `dashboardWindow()` computed, and hands the rows here.
 *
 * Rules worth knowing:
 *
 * - **A run counts once**, whichever surface ran it. `failed` and `cancelled` are
 *   separate, because a user pressing Stop is not a fault.
 * - **`successRate` is completed ÷ (completed + failed)** — cancelled runs are
 *   excluded from the denominator so stopping work cannot change a quality figure,
 *   but they remain in `runs` so they cannot be hidden either.
 * - **`avgDurationMs` averages only the runs that measured one** and reports how
 *   many did, the way the Dashboard treats token coverage.
 * - **`tokens` sums reported counts only.** An absent count adds nothing and is
 *   never treated as zero.
 */

export interface AgentRunAggregateInput {
  runs: AgentRun[];
  window: DashboardWindow;
  tzOffsetMinutes: number;
}

function totalsOf(runs: AgentRun[]): AgentRunTotals {
  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  let measuredDurations = 0;
  let durationSum = 0;
  let tokens = 0;
  let tokensMeasured = 0;

  for (const run of runs) {
    if (run.status === 'completed') completed += 1;
    else if (run.status === 'failed') failed += 1;
    else if (run.status === 'cancelled') cancelled += 1;

    if (typeof run.durationMs === 'number') {
      measuredDurations += 1;
      durationSum += run.durationMs;
    }
    // `completion` is the produced half; a runtime that reported only a prompt
    // count would make the figure incomparable with the rest of the Dashboard.
    const reported = run.tokens?.completion;
    if (typeof reported === 'number') {
      tokensMeasured += 1;
      tokens += reported;
    }
  }

  const finished = completed + failed;
  return {
    runs: runs.length,
    completed,
    failed,
    cancelled,
    successRate: finished > 0 ? (completed / finished) * 100 : null,
    avgDurationMs: measuredDurations > 0 ? durationSum / measuredDurations : null,
    measuredDurations,
    tokens,
    tokensMeasured,
  };
}

export function aggregateAgentRuns(input: AgentRunAggregateInput): AgentRunMetrics {
  const { runs, window, tzOffsetMinutes } = input;
  const series = Array.from({ length: window.bucketStarts.length }, () => 0);
  const current: AgentRun[] = [];
  const previous: AgentRun[] = [];

  for (const run of runs) {
    const index = dashboardBucketIndex(run.startedAt, window, tzOffsetMinutes);
    if (index !== null) {
      series[index] = (series[index] ?? 0) + 1;
      current.push(run);
      continue;
    }
    if (dashboardPreviousBucketIndex(run.startedAt, window, tzOffsetMinutes) !== null) previous.push(run);
  }

  return { ...totalsOf(current), series, previous: totalsOf(previous) };
}
