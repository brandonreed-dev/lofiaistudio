// ============================================
// Dashboard Types
// ============================================

import type { ActivityEvent } from './activity.js';
import type { Modality } from './modality.js';
import type { WorkflowRun } from './workflows.js';

export interface DashboardSummary {
  agents: {
    total: number;
    active: number;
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
  /** Earliest usage row ever recorded; absent when nothing has been measured. */
  usageSince?: string;
}
