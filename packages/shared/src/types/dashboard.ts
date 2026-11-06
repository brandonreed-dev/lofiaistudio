// ============================================
// Dashboard Types
// ============================================

import type { ActivityEvent } from './activity.js';
import type { AgentRun } from './agentRuns.js';
import type { Modality } from './modality.js';
import type { WorkflowRun } from './workflows.js';

export interface DashboardSummary {
  agents: {
    total: number;
    active: number;
    /** Runs in flight right now (`agentRuns.status === 'running'`). */
    running: number;
    /** Runs started in the last 24 hours. */
    runs24h: number;
    /** The newest runs, for the Agents card. */
    recentRuns: AgentRun[];
  };
  workflows: {
    total: number;
    runs24h: number;
    running: number;
  };
  /**
   * Cron schedules (the Jobs panel). Named `jobs` rather than `tasks` because the
   * `tasks` domain is now the Kanban board — see `types/tasks.ts`.
   */
  jobs: {
    total: number;
    enabled: number;
    nextRunAt?: string;
  };
  skills: {
    total: number;
    enabled: number;
  };
  runtimes: {
    total: number;
    connected: number;
    models: number;
    /** Models a runtime reports as `loaded` right now. */
    loaded: number;
    /** Discovered models per modality, summed across runtimes. */
    byModality: Record<Modality, number>;
  };
  activity: ActivityEvent[];
  recentRuns: WorkflowRun[];
}

/** A window of time the dashboard reports over. */
export type DashboardRange = 'today' | '7d' | '30d' | '90d';

/** How a range is bucketed for its chart. */
export type DashboardBucket = 'hour' | 'day' | '3day';

/**
 * A computed range window.
 *
 * `bucketStarts` and `labels` are parallel arrays; a series value at index `i`
 * belongs to `bucketStarts[i]`. The previous window has the same bucket count,
 * so the chart can draw a dashed comparison line without recomputing indices.
 */
export interface DashboardWindow {
  range: DashboardRange;
  bucket: DashboardBucket;
  /** Inclusive start of the current window (ISO). */
  from: string;
  /** End of the current window — "now" (ISO). */
  to: string;
  previousFrom: string;
  previousTo: string;
  bucketStarts: string[];
  labels: string[];
}

export interface DashboardTotals {
  requests: number;
  errors: number;
  computeMs: number;
  assets: number;
  /** Completion tokens, from the requests that reported them. */
  tokens: number;
}

/** Per metric → per modality → per bucket. */
export interface DashboardSeries {
  requests: Record<Modality, number[]>;
  computeMs: Record<Modality, number[]>;
  assets: Record<Modality, number[]>;
  tokens: Record<Modality, number[]>;
}

/**
 * How much of the text traffic actually reported token counts.
 *
 * Token figures are therefore a measured subset, not a fabricated total. The
 * panel prints this next to every token number.
 */
export interface TokenCoverage {
  textRequests: number;
  textRequestsWithTokens: number;
  /** Distinct runtimes that served text requests in the window. */
  textRuntimes: string[];
  /** Distinct runtimes that reported token counts for those requests. */
  reportingRuntimes: string[];
}

export interface ModelUsageRow {
  modelId: string;
  runtime?: string;
  modality: Modality;
  requests: number;
  errors: number;
  avgLatencyMs: number | null;
  /** Completion tokens reported for this model. */
  tokens: number;
  /** Completion tokens ÷ token-reporting generation seconds, or null. */
  tokensPerSecond: number | null;
  lastUsedAt?: string;
}

/** `GET /api/dashboard/metrics` — the dashboard's analytics payload. */
export interface DashboardMetrics {
  range: DashboardRange;
  window: DashboardWindow;
  series: DashboardSeries;
  previousSeries: DashboardSeries;
  totals: DashboardTotals;
  previousTotals: DashboardTotals;
  models: ModelUsageRow[];
  /** Requests by local weekday (Sunday-first) and hour. */
  heatmap: { counts: number[][]; max: number };
  tokenCoverage: TokenCoverage;
  /** Recorded agent work in the window, from the `agentRuns` collection. */
  agents: AgentRunMetrics;
  /** Earliest usage row ever recorded; absent when nothing has been measured. */
  usageSince?: string;
  /**
   * How much of the window a project scope covered — present only when the request named a project.
   *
   * The figures above are then a **subset**, and this is the denominator: `inScope` of `total`, with
   * `unattributed` naming how many rows carry no project at all (they are `Internal`, and All projects
   * shows them). A scoped figure without it would be a number nobody could check.
   */
  scope?: DashboardScopeCoverage;
}

/** The coverage line a scoped `/metrics` response carries. */
export interface DashboardScopeCoverage {
  /** The project the figures were cut to. */
  project: string;
  /** Rows in the window, before the scope. */
  total: number;
  /** Rows the scope kept. */
  inScope: number;
  /** Rows in the window carrying no project at all. */
  unattributed: number;
}

/**
 * Recorded agent work over one window.
 *
 * Separate from `DashboardTotals` on purpose: those count *generation requests*,
 * while these count *agents doing work* — one run can be several model rounds plus
 * tool calls, and a run that never reached a model (a missing model, an aborted
 * start) is still a run that happened.
 */
export interface AgentRunTotals {
  runs: number;
  completed: number;
  failed: number;
  cancelled: number;
  /** completed ÷ (completed + failed); `null` when nothing finished either way. */
  successRate: number | null;
  /** Mean duration over the runs that measured one; `null` when none did. */
  avgDurationMs: number | null;
  /** How many runs reported a duration — the rest are unknown, not zero. */
  measuredDurations: number;
  /** Completion tokens from the runs that reported them. */
  tokens: number;
  /** How many runs reported token counts. */
  tokensMeasured: number;
}

export interface AgentRunMetrics extends AgentRunTotals {
  /** Runs per chart bucket, current window only. */
  series: number[];
  previous: AgentRunTotals;
}
