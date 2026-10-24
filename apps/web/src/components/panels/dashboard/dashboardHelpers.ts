import type {
  AgentRunMetrics,
  CalendarEvent,
  DashboardMetrics,
  DashboardSummary,
  Modality,
  ModelUsageRow,
  RuntimeStatus,
  Task,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { dashboardBucketIndex, RUNTIME_LABELS } from '@lofiaistudio/shared';
import { durationBetween, formatDuration } from '@/lib/format';
import type {
  DashboardInsight,
  DashboardMetric,
  DashboardRunFilter,
  KpiModel,
  LeaderboardSortKey,
  NextCalendarEvent,
  WorkflowReliabilityRow,
} from './types';

/**
 * Every derivation the Dashboard renders, as pure functions.
 *
 * Components wire state into these; the honesty rules live here — what a token
 * figure actually covers, which runs belong to the window, and which "insight"
 * is a real signal rather than a sentence someone made up.
 */

// ── Formatting ──────────────────────────────────────────────────────────────

/** Compact count (`1.2k`, `3.4M`). */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

/** The unit-aware formatter for a chart metric / KPI figure. */
export function formatMetricValue(value: number, metric: DashboardMetric): string {
  if (metric === 'computeMs') return formatDuration(value);
  if (metric === 'tokens') return formatCompact(value);
  return Math.round(value).toLocaleString();
}

/** Percent change vs the previous period; `null` when the baseline is zero. */
export function percentDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return ((current - previous) / previous) * 100;
}

/** Sum the visible modalities' buckets into one series. */
export function sumSeries(series: Record<Modality, number[]>, hidden: Modality[] = []): number[] {
  const length = Math.max(0, ...Object.values(series).map((values) => values.length));
  return Array.from({ length }, (_, index) =>
    (Object.keys(series) as Modality[])
      .filter((modality) => !hidden.includes(modality))
      .reduce((sum, modality) => sum + (series[modality]?.[index] ?? 0), 0),
  );
}

/** Total of a numeric series. */
export function seriesTotal(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0);
}

/**
 * How much of the text traffic reported tokens.
 *
 * Token figures are a measured subset, and this sentence is what stops the
 * number reading like a complete total.
 */
export function tokenCoverageLabel(metrics: DashboardMetrics): string {
  const { textRequests, textRequestsWithTokens, textRuntimes, reportingRuntimes } = metrics.tokenCoverage;
  if (textRequests === 0) return 'No text requests in this period';
  if (reportingRuntimes.length === 0) return 'No runtime reported token counts';
  const percent = Math.round((textRequestsWithTokens / textRequests) * 100);
  return `Reported by ${reportingRuntimes.length} of ${textRuntimes.length} text runtimes · ${percent}% of requests`;
}

/**
 * Aggregate throughput over the models that reported both tokens and time.
 *
 * Computed as Σ tokens ÷ Σ (tokens ÷ per-model tok/s), i.e. the same weighted
 * average as Σ tokens ÷ Σ seconds — without needing a stored seconds column.
 */
export function throughput(metrics: DashboardMetrics): number | null {
  let tokens = 0;
  let seconds = 0;
  for (const row of metrics.models) {
    if (row.tokens <= 0 || !row.tokensPerSecond || row.tokensPerSecond <= 0) continue;
    tokens += row.tokens;
    seconds += row.tokens / row.tokensPerSecond;
  }
  return seconds > 0 ? Math.round((tokens / seconds) * 10) / 10 : null;
}

// ── Runs & reliability ──────────────────────────────────────────────────────

/** Runs whose `startedAt` falls inside `[from, to]`. */
export function runsInWindow(runs: WorkflowRun[], from: string, to: string): WorkflowRun[] {
  return runs.filter((run) => run.startedAt >= from && run.startedAt <= to);
}

/** Finished runs' success rate, or null when nothing finished. */
export function runSuccessRate(runs: WorkflowRun[]): number | null {
  const finished = runs.filter((run) => run.status === 'completed' || run.status === 'failed');
  if (finished.length === 0) return null;
  return (finished.filter((run) => run.status === 'completed').length / finished.length) * 100;
}

/** Per-workflow reliability from the runs already filtered to the window. */
export function workflowReliability(runs: WorkflowRun[]): WorkflowReliabilityRow[] {
  const rows = new Map<string, WorkflowReliabilityRow & { durationMs: number; durationCount: number }>();

  for (const run of runs) {
    let row = rows.get(run.workflowId);
    if (!row) {
      row = {
        workflowId: run.workflowId,
        name: run.workflowName,
        runs: 0,
        completed: 0,
        failed: 0,
        successRate: 0,
        avgDurationMs: null,
        durationMs: 0,
        durationCount: 0,
      };
      rows.set(run.workflowId, row);
    }
    row.runs += 1;
    if (run.status === 'completed') row.completed += 1;
    if (run.status === 'failed') row.failed += 1;
    const duration = durationBetween(run.startedAt, run.completedAt);
    if (duration !== null) {
      row.durationMs += duration;
      row.durationCount += 1;
    }
  }

  return [...rows.values()]
    .map((entry) => {
      const { durationMs, durationCount, ...row } = entry;
      return {
        ...row,
        successRate: row.completed + row.failed > 0 ? (row.completed / (row.completed + row.failed)) * 100 : 0,
        avgDurationMs: durationCount > 0 ? Math.round(durationMs / durationCount) : null,
      };
    })
    .sort((a, b) => b.runs - a.runs);
}

/** Runs for the table, newest first, with the status filter applied. */
export function filteredRuns(runs: WorkflowRun[], filter: DashboardRunFilter, limit = 10): WorkflowRun[] {
  return runs
    .filter((run) => {
      if (filter === 'all') return true;
      if (filter === 'running') return run.status === 'running' || run.status === 'pending';
      return run.status === filter;
    })
    .slice()
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, limit);
}

/** A run's duration, or the elapsed time of an in-flight run. */
export function runDurationLabel(run: WorkflowRun, now = new Date()): string {
  const duration = durationBetween(run.startedAt, run.completedAt);
  if (duration !== null) return formatDuration(duration);
  const started = Date.parse(run.startedAt);
  if (Number.isNaN(started)) return '—';
  return `${formatDuration(Math.max(0, now.getTime() - started))} (running)`;
}

/** Count runs per chart bucket, for the Workflow-runs KPI sparkline. */
export function runSeries(runs: WorkflowRun[], metrics: DashboardMetrics): number[] {
  const buckets = Array.from({ length: metrics.window.labels.length }, () => 0);
  const offset = new Date().getTimezoneOffset();
  for (const run of runs) {
    const index = dashboardBucketIndex(run.startedAt, metrics.window, offset);
    if (index !== null) buckets[index] = (buckets[index] ?? 0) + 1;
  }
  return buckets;
}

// ── KPI cards ───────────────────────────────────────────────────────────────

export interface KpiInput {
  summary: DashboardSummary;
  metrics: DashboardMetrics;
  runs: WorkflowRun[];
}

/**
 * The KPI row: eight cards, using only measured figures.
 *
 * Tokens and throughput carry their coverage caption; Active agents is the real
 * status count, because `Agent.runCount` is not maintained anywhere; Agent tasks
 * is the recorded-run measurement.
 *
 * **Cloud spend is not one of them.** It was retired from the row by the UX pass:
 * a local-first studio records no cost on a run, so the card read `$0.00` on every
 * install that had not used a cloud node — a figure with no information in it. The
 * sums are still derivable from the runs (`costEstimate.estimatedCost`), so the
 * card can come back with a test the day a cloud node is priced.
 */
export function buildKpis({ summary, metrics, runs }: KpiInput): KpiModel[] {
  const currentRuns = runsInWindow(runs, metrics.window.from, metrics.window.to);
  const previousRuns = runsInWindow(runs, metrics.window.previousFrom, metrics.window.previousTo);
  const success = runSuccessRate(currentRuns);
  const measuredTokens = metrics.totals.tokens > 0;
  const coverage = tokenCoverageLabel(metrics);
  const throughputValue = throughput(metrics);

  return [
    {
      key: 'requests',
      label: 'Requests',
      value: formatMetricValue(metrics.totals.requests, 'requests'),
      delta: percentDelta(metrics.totals.requests, metrics.previousTotals.requests),
      series: sumSeries(metrics.series.requests),
      tone: 'accent',
      metric: 'requests',
    },
    {
      key: 'tokens',
      label: 'Tokens generated',
      value: measuredTokens ? formatCompact(metrics.totals.tokens) : '—',
      detail: measuredTokens ? coverage : 'No runtime reported token counts',
      delta: measuredTokens ? percentDelta(metrics.totals.tokens, metrics.previousTotals.tokens) : null,
      ...(measuredTokens ? { series: sumSeries(metrics.series.tokens) } : {}),
      tone: 'cyan',
      metric: 'tokens',
    },
    {
      key: 'throughput',
      label: 'Throughput',
      value: throughputValue !== null ? `${throughputValue.toFixed(1)} tok/s` : '—',
      detail: throughputValue !== null ? coverage : 'No runtime reported token counts',
      delta: null,
      tone: 'pink',
    },
    {
      key: 'compute',
      label: 'Generation time',
      value: formatMetricValue(metrics.totals.computeMs, 'computeMs'),
      delta: percentDelta(metrics.totals.computeMs, metrics.previousTotals.computeMs),
      series: sumSeries(metrics.series.computeMs),
      tone: 'amber',
      metric: 'computeMs',
    },
    {
      key: 'runs',
      label: 'Workflow runs',
      value: String(currentRuns.length),
      detail: success === null ? 'No finished runs' : `${success.toFixed(1)}% ok`,
      delta: percentDelta(currentRuns.length, previousRuns.length),
      series: runSeries(currentRuns, metrics),
      tone: 'green',
      view: 'workflows',
    },
    {
      key: 'assets',
      label: 'Assets generated',
      value: formatMetricValue(metrics.totals.assets, 'assets'),
      delta: percentDelta(metrics.totals.assets, metrics.previousTotals.assets),
      series: sumSeries(metrics.series.assets),
      tone: 'blue',
      metric: 'assets',
    },
    // Cloud spend sat here. See the note on `buildKpis`: the card is retired until
    // a cloud node is priced, and `KpiKey` no longer carries the key.
    {
      key: 'agents',
      label: 'Active agents',
      value: `${summary.agents.active} / ${summary.agents.total}`,
      detail: summary.agents.running > 0 ? `${summary.agents.running} running now` : 'active now',
      delta: null,
      tone: 'pink',
      view: 'agents',
    },
    {
      // The mock's "Agent tasks" card, which this panel used to leave out because
      // `Agent.runCount` was never maintained. It is a real measurement now: one row
      // per recorded run, with the coverage of its own duration and token figures.
      key: 'agentTasks',
      label: 'Agent tasks',
      value: formatCompact(metrics.agents.runs),
      detail: agentTaskDetail(metrics.agents),
      delta: percentDelta(metrics.agents.runs, metrics.agents.previous.runs),
      ...(metrics.agents.runs > 0 ? { series: metrics.agents.series } : {}),
      tone: 'cyan',
      view: 'agents',
    },
  ];
}

/**
 * The agent-task card's caption.
 *
 * Says how much of the figure is measured, the way the token card does: a run that
 * never reported a duration (or a token count) is unknown, not zero, so an average
 * over three of nine runs must not read as an average over nine.
 */
export function agentTaskDetail(agents: AgentRunMetrics): string {
  if (agents.runs === 0) return 'no agent work in this period';
  const rate = agents.successRate === null ? '—' : `${agents.successRate.toFixed(0)}% ok`;
  const avg = agents.avgDurationMs === null ? '— avg' : `${(agents.avgDurationMs / 1000).toFixed(1)}s avg`;
  const measured =
    agents.measuredDurations === agents.runs ? '' : ` · measured ${agents.measuredDurations} of ${agents.runs}`;
  return `${rate} · ${avg}${measured}`;
}

// ── Insights ────────────────────────────────────────────────────────────────

export interface InsightInput {
  summary: DashboardSummary;
  metrics: DashboardMetrics;
  runs: WorkflowRun[];
  runtimes: RuntimeStatus[];
  tasks: Task[];
}

/** Deterministic "needs attention" signals — no model, no invented prose. */
export function buildInsights({ summary, metrics, runs, runtimes, tasks }: InsightInput): DashboardInsight[] {
  const insights: DashboardInsight[] = [];
  const offline = runtimes.filter((runtime) => !runtime.connected);

  if (offline.length > 0) {
    insights.push({
      id: 'offline-runtimes',
      tone: 'amber',
      title: `${offline.length} runtime${offline.length === 1 ? '' : 's'} offline`,
      detail: `${offline.map((runtime) => RUNTIME_LABELS[runtime.type] ?? runtime.type).join(', ')} — models on those runtimes cannot be used.`,
      actionLabel: 'Open Servers',
      view: 'servers',
    });
  }

  const reliability = workflowReliability(runsInWindow(runs, metrics.window.from, metrics.window.to));
  const worst = reliability.filter((row) => row.failed > 0).sort((a, b) => b.failed - a.failed)[0];
  if (worst) {
    insights.push({
      id: 'failing-workflow',
      tone: 'red',
      title: `${worst.name} failed ${worst.failed} time${worst.failed === 1 ? '' : 's'}`,
      detail: `${worst.runs} run${worst.runs === 1 ? '' : 's'} in this period · ${worst.successRate.toFixed(1)}% success.`,
      actionLabel: 'Open Workflows',
      view: 'workflows',
    });
  }

  const deadlines = taskDeadlines(tasks);
  if (deadlines.overdue > 0) {
    insights.push({
      id: 'overdue-tasks',
      tone: 'amber',
      title: `${deadlines.overdue} overdue card${deadlines.overdue === 1 ? '' : 's'}`,
      detail: `${deadlines.dueThisWeek} more due in the next seven days.`,
      actionLabel: 'Open Board',
      view: 'tasks',
    });
  }

  if (metrics.totals.errors > 0) {
    insights.push({
      id: 'failed-requests',
      tone: 'red',
      title: `${metrics.totals.errors} failed request${metrics.totals.errors === 1 ? '' : 's'}`,
      detail: `Out of ${metrics.totals.requests} in this period. The activity log has the errors.`,
      actionLabel: 'Open Activity',
      view: 'activity',
    });
  }

  if (summary.runtimes.models > 0 && summary.runtimes.loaded === 0) {
    insights.push({
      id: 'nothing-loaded',
      tone: 'accent',
      title: 'No models are loaded',
      detail: `${summary.runtimes.models} models are installed, but none report a loaded state.`,
      actionLabel: 'Open Models',
      view: 'models',
    });
  }

  return insights.slice(0, 4);
}

// ── Calendar & board ────────────────────────────────────────────────────────

function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dateAtMinutes(dayKey: string, minutes: number): Date {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, Math.floor(minutes / 60), minutes % 60);
}

/** The next event that has not finished yet, from the stored local-day model. */
export function nextCalendarEvent(events: CalendarEvent[], now = new Date()): NextCalendarEvent | null {
  let next: NextCalendarEvent | null = null;
  for (const event of events) {
    const startsAt = dateAtMinutes(event.date, event.startMinutes);
    const endsAt = dateAtMinutes(event.date, event.endMinutes);
    if (endsAt.getTime() < now.getTime()) continue;
    if (!next || startsAt.getTime() < next.startsAt.getTime()) {
      next = {
        name: event.name,
        startsAt,
        startsInMinutes: Math.max(0, Math.round((startsAt.getTime() - now.getTime()) / 60_000)),
      };
    }
  }
  return next;
}

/** Open cards due today/this week and already overdue. */
export function taskDeadlines(tasks: Task[], now = new Date()): { overdue: number; dueThisWeek: number } {
  const today = localDayKey(now);
  const inAWeek = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const open = tasks.filter((task) => task.status !== 'done' && Boolean(task.dueDate));
  return {
    overdue: open.filter((task) => (task.dueDate ?? '') < today).length,
    dueThisWeek: open.filter((task) => {
      const due = task.dueDate ?? '';
      return due >= today && due <= inAWeek;
    }).length,
  };
}

/** "in 2h" / "in 15m" / "now" for the next-event row. */
export function relativeMinutes(minutes: number): string {
  if (minutes <= 0) return 'now';
  if (minutes < 60) return `in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest > 0 ? `in ${hours}h ${rest}m` : `in ${hours}h`;
  return `in ${Math.round(hours / 24)}d`;
}

// ── Heatmap ─────────────────────────────────────────────────────────────────

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** The busiest hour × weekday cell, with a readable label. */
export function heatmapPeak(counts: number[][]): { day: number; hour: number; count: number; label: string } {
  let best = { day: 0, hour: 0, count: 0 };
  counts.forEach((row, day) =>
    row.forEach((count, hour) => {
      if (count > best.count) best = { day, hour, count };
    }),
  );
  const hour = best.hour % 12 || 12;
  return {
    ...best,
    label: `${WEEKDAYS[best.day] ?? ''} ${hour}${best.hour < 12 ? ' AM' : ' PM'}`,
  };
}

// ── Model leaderboard ───────────────────────────────────────────────────────

export function modelKey(row: ModelUsageRow): string {
  return `${row.runtime ?? ''}:${row.modelId}`;
}

export function modelErrorRate(row: ModelUsageRow): number {
  return row.requests > 0 ? (row.errors / row.requests) * 100 : 0;
}

/** Sort the leaderboard; nulls (unreported latency/tokens) sort last either way. */
export function sortModelRows(rows: ModelUsageRow[], key: LeaderboardSortKey, direction: 1 | -1): ModelUsageRow[] {
  const valueOf = (row: ModelUsageRow): string | number | null => {
    if (key === 'model') return row.modelId.toLowerCase();
    if (key === 'latency') return row.avgLatencyMs;
    if (key === 'tokensPerSecond') return row.tokensPerSecond;
    if (key === 'errors') return modelErrorRate(row);
    return row.requests;
  };

  return rows.slice().sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (typeof left === 'string' || typeof right === 'string') {
      return String(left).localeCompare(String(right)) * direction;
    }
    return (left - right) * direction;
  });
}

// ── Export & clock ──────────────────────────────────────────────────────────

/** The chart's series as CSV (`date,text,image,audio,video,3d`). */
export function buildDashboardCsv(metrics: DashboardMetrics, metric: DashboardMetric): string {
  const modalities: Modality[] = ['text', 'image', 'audio', 'video', '3d'];
  const lines = [`date,${modalities.join(',')}`];
  metrics.window.labels.forEach((label, index) => {
    lines.push(`${label},${modalities.map((modality) => metrics.series[metric][modality]?.[index] ?? 0).join(',')}`);
  });
  return lines.join('\n');
}

/** "Updated 12:04" — the summary/metrics query's own `dataUpdatedAt`. */
export function updatedAtLabel(timestamp: number): string {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
