import type { ActivityStatus } from '@lofiaistudio/shared';
import type { View } from '@/routes/viewTypes';

/** The range selector. Values are also the persisted key. */
export type ActivityRange = '1h' | '24h' | '7d' | '30d';

/** Row density in the event log. */
export type ActivityDensity = 'detailed' | 'compact';

/**
 * `unknown` is not a status the server writes: it is what a row recorded before
 * instrumentation shows. Keeping it explicit is what stops the panel from
 * inferring an outcome from `tone` (amber is a successful 3D run, not a warning).
 */
export type ActivityOutcome = ActivityStatus | 'unknown';

export type ActivityPreset = 'all' | 'errors' | 'slow' | 'workflows' | 'agents' | 'media';

/**
 * The facet filters.
 *
 * There is **no `projects` facet**, deliberately: the project is the Studio-wide scope, chosen once in
 * the panel's picker, and a second per-panel project filter beside it would be two answers to one
 * question (`docs/refactor/15-projects-sprint.md`, Phase 5).
 */
export interface ActivityFilters {
  types: string[];
  statuses: string[];
  models: string[];
  entities: string[];
  environments: string[];
}

export type ActivityFacetKey = keyof ActivityFilters;

/** A parsed search box: `type:image status:error model:gemma >5s`. */
export interface ActivityQuery {
  free: string;
  type?: string;
  status?: ActivityStatus;
  modelId?: string;
  minDurationMs?: number;
}

export interface ActivityWindow {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  bucketCount: number;
  /** Set when the user zoomed into a bucket. */
  custom: boolean;
}

export interface ActivityBucket {
  start: Date;
  end: Date;
  label: string;
  events: ActivityEventLike[];
}

/** The fields the panel reads; a `ActivityEvent` satisfies it. */
export type ActivityEventLike = {
  id: string;
  type: string;
  title: string;
  message: string;
  tone: string;
  status?: ActivityStatus;
  durationMs?: number;
  modelId?: string;
  runtime?: string;
  tokens?: { prompt?: number; completion?: number; total?: number };
  error?: string;
  trigger?: string;
  entityType?: string;
  entityId?: string;
  projectId?: string;
  environment?: string;
  createdAt: string;
  cost?: { amount?: number; currency?: string };
};

export interface ActivityCoverage {
  total: number;
  withStatus: number;
  withDuration: number;
  withTokens: number;
  withModel: number;
  withCost: number;
  withProject: number;
  withEnvironment: number;
}

export interface ActivityKpi {
  id: string;
  label: string;
  value: string;
  /** Secondary figure rendered beside the value (p95, coverage, …). */
  sub?: string;
  detail?: string;
  delta: number | null;
  /** For figures where down is good (errors, latency). */
  inverse?: boolean;
  series?: number[];
  color: string;
}

export interface ActivityFacetOption {
  value: string;
  label: string;
  color?: string;
  count: number;
}

export interface ActivityFacets {
  types: ActivityFacetOption[];
  statuses: ActivityFacetOption[];
  models: ActivityFacetOption[];
  entities: ActivityFacetOption[];
  environments: ActivityFacetOption[];
}

export interface ActivityErrorGroup {
  message: string;
  count: number;
  lastSeen: string;
}

export interface ActivityModelCount {
  modelId: string;
  runtime?: string;
  count: number;
}

export type ActivitySortKey = 'time' | 'type' | 'title' | 'duration' | 'tokens';

/** A destination for the drawer's “Open in …” action. */
export interface ActivityEntityTarget {
  view: View;
  label: string;
}

/** Everything the panel derives once and hands to its regions. */
