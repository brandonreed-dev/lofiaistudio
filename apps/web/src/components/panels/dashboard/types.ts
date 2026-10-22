import type { DashboardRange } from '@lofiaistudio/shared';
import type { View } from '@/routes/viewTypes';

/** The chart metric tabs. `computeMs` is wall-clock generation time. */
export type DashboardMetric = 'requests' | 'tokens' | 'computeMs' | 'assets';

/** The recent-runs status filter. `running` includes queued (`pending`) runs. */
export type DashboardRunFilter = 'all' | 'completed' | 'failed' | 'running';

export type KpiTone = 'accent' | 'green' | 'cyan' | 'amber' | 'pink' | 'blue';

export type KpiKey =
  'requests' | 'tokens' | 'throughput' | 'compute' | 'runs' | 'assets' | 'spend' | 'agents' | 'agentTasks';

/** One KPI card, derived from the summary/metrics/runs by `buildKpis`. */
export interface KpiModel {
  key: KpiKey;
  label: string;
  value: string;
  /** Coverage or secondary figure, e.g. "reported by 2 of 3 text runtimes". */
  detail?: string;
  /** Percent change vs the previous window; `null` when it cannot be computed. */
  delta: number | null;
  /** Sparkline values, when the metric has a bucket series. */
  series?: number[];
  tone: KpiTone;
  /** Clicking a series-backed card switches the chart metric. */
  metric?: DashboardMetric;
  /** Clicking a count card navigates. */
  view?: View;
}

export type LeaderboardSortKey = 'model' | 'requests' | 'tokensPerSecond' | 'latency' | 'errors';

/** A deterministic "needs attention" row on the Insights card. */
export interface DashboardInsight {
  id: string;
  tone: 'amber' | 'red' | 'accent' | 'green';
  title: string;
  detail: string;
  actionLabel: string;
  view: View;
}

/** A workflow's reliability inside the selected range. */
export interface WorkflowReliabilityRow {
  workflowId: string;
  name: string;
  runs: number;
  completed: number;
  failed: number;
  successRate: number;
  avgDurationMs: number | null;
}

/** The next calendar event that has not finished yet. */
export interface NextCalendarEvent {
  name: string;
  startsAt: Date;
  startsInMinutes: number;
}

/** The selected range as a convenience alias for props. */
export type Range = DashboardRange;
