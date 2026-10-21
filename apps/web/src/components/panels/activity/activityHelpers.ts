import type { ActivityStatus } from '@lofiaistudio/shared';
import {
  ACTIVITY_STATUS_META,
  ACTIVITY_STATUS_ORDER,
  MEDIA_TYPES,
  RANGE_MS,
  entityView,
  typeMeta,
} from './activityCatalog';
import type {
  ActivityBucket,
  ActivityCoverage,
  ActivityEntityTarget,
  ActivityErrorGroup,
  ActivityEventLike,
  ActivityFacetKey,
  ActivityFacets,
  ActivityFilters,
  ActivityKpi,
  ActivityModelCount,
  ActivityOutcome,
  ActivityPreset,
  ActivityQuery,
  ActivityRange,
  ActivitySortKey,
  ActivityWindow,
} from './types';

const HOUR = 3_600_000;
const DAY = 86_400_000;

/** The window for a range, or for a bucket the user zoomed into. */
export function activityWindow(
  range: ActivityRange,
  now: Date = new Date(),
  custom?: { from: string; to: string } | null,
): ActivityWindow {
  if (custom) {
    const from = new Date(custom.from);
    const to = new Date(custom.to);
    // The previous window matches the actual zoom span; only the bucket count
    // has a floor, so a 5-minute bucket still gets a readable 8 bars.
    const span = Math.max(1, to.getTime() - from.getTime());
    return {
      from,
      to,
      previousFrom: new Date(from.getTime() - span),
      previousTo: from,
      bucketCount: Math.min(24, Math.max(8, Math.round(span / HOUR))),
      custom: true,
    };
  }

  const span = RANGE_MS[range];
  const from = new Date(now.getTime() - span);
  const bucketCount = range === '1h' ? 12 : range === '24h' ? 24 : range === '7d' ? 28 : 30;
  return {
    from,
    to: now,
    previousFrom: new Date(from.getTime() - span),
    previousTo: from,
    bucketCount,
    custom: false,
  };
}

function bucketLabel(start: Date, widthMs: number): string {
  if (widthMs >= DAY) return `${start.getMonth() + 1}/${start.getDate()}`;
  return `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
}

/** Split a window into its buckets, dropping events outside it. */
export function bucketize(events: ActivityEventLike[], window: ActivityWindow): ActivityBucket[] {
  const fromMs = window.from.getTime();
  const toMs = window.to.getTime();
  const width = Math.max(1, (toMs - fromMs) / window.bucketCount);
  const buckets: ActivityBucket[] = Array.from({ length: window.bucketCount }, (_, index) => {
    const start = new Date(fromMs + index * width);
    return { start, end: new Date(fromMs + (index + 1) * width), label: bucketLabel(start, width), events: [] };
  });

  for (const event of events) {
    const at = Date.parse(event.createdAt);
    if (!Number.isFinite(at) || at < fromMs || at > toMs) continue;
    const index = Math.min(window.bucketCount - 1, Math.max(0, Math.floor((at - fromMs) / width)));
    buckets[index]!.events.push(event);
  }
  return buckets;
}

/** The events inside a window (used by the zoom chip and the chart). */
export function eventsInWindow(events: ActivityEventLike[], window: ActivityWindow): ActivityEventLike[] {
  const from = window.from.getTime();
  const to = window.to.getTime();
  return events.filter((event) => {
    const at = Date.parse(event.createdAt);
    return Number.isFinite(at) && at >= from && at <= to;
  });
}

/** The events in the previous window, for deltas. */
export function previousWindowEvents(events: ActivityEventLike[], window: ActivityWindow): ActivityEventLike[] {
  const from = window.previousFrom.getTime();
  const to = window.previousTo.getTime();
  return events.filter((event) => {
    const at = Date.parse(event.createdAt);
    return Number.isFinite(at) && at >= from && at <= to;
  });
}

/** Explicit outcome, or `unknown` for a row written before instrumentation. */
export function eventOutcome(event: ActivityEventLike): ActivityOutcome {
  return event.status ?? 'unknown';
}

const VALID_STATUSES = new Set<ActivityStatus>(['success', 'warning', 'error', 'info']);

/**
 * Parse the search box's mini-language.
 *
 * Only tokens the data can answer are honoured; an unknown `status:` value stays
 * in the free-text terms rather than silently matching nothing.
 */
export function parseActivityQuery(text: string): ActivityQuery {
  const query: ActivityQuery = { free: '' };
  const free: string[] = [];

  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    const scoped = /^(type|status|model):(.+)$/i.exec(token);
    if (scoped) {
      const key = scoped[1]!.toLowerCase();
      const value = scoped[2]!.toLowerCase();
      if (key === 'type') {
        query.type = value;
      } else if (key === 'status' && VALID_STATUSES.has(value as ActivityStatus)) {
        query.status = value as ActivityStatus;
      } else if (key === 'model') {
        query.modelId = value;
      } else {
        free.push(token);
      }
      continue;
    }

    const duration = /^>(\d+(?:\.\d+)?)s?$/i.exec(token);
    if (duration) {
      query.minDurationMs = Math.round(Number(duration[1]) * 1000);
      continue;
    }
    free.push(token);
  }

  query.free = free.join(' ').toLowerCase();
  return query;
}

/** A preset is a predicate, not a second set of filters to keep in sync. */
export function presetMatches(preset: ActivityPreset, event: ActivityEventLike): boolean {
  switch (preset) {
    case 'all':
      return true;
    case 'errors':
      return eventOutcome(event) === 'error';
    case 'slow':
      return (event.durationMs ?? 0) > 5000;
    case 'workflows':
      return event.type.startsWith('workflow.') || event.entityType === 'workflow' || event.entityType === 'workflows';
    case 'agents':
      return event.type.startsWith('agent') || event.entityType === 'agent' || event.entityType === 'agents';
    case 'media':
      return MEDIA_TYPES.has(event.type);
  }
}

/** Apply the preset, the facet checkboxes and the parsed search together (AND). */
export function applyActivityFilters(
  events: ActivityEventLike[],
  filters: ActivityFilters,
  query: ActivityQuery,
  preset: ActivityPreset = 'all',
): ActivityEventLike[] {
  const types = new Set(filters.types);
  const statuses = new Set(filters.statuses);
  const models = new Set(filters.models);
  const entities = new Set(filters.entities);
  const projects = new Set(filters.projects);
  const environments = new Set(filters.environments);

  return events.filter((event) => {
    if (!presetMatches(preset, event)) return false;
    if (types.size > 0 && !types.has(event.type)) return false;
    if (statuses.size > 0 && !statuses.has(eventOutcome(event))) return false;
    if (models.size > 0 && !models.has(event.modelId ?? '')) return false;
    if (entities.size > 0 && !entities.has(event.entityType ?? 'unknown')) return false;
    if (projects.size > 0 && !projects.has(event.projectId ?? '')) return false;
    if (environments.size > 0 && !environments.has(event.environment ?? '')) return false;

    if (query.type && !event.type.toLowerCase().includes(query.type)) return false;
    if (query.status && eventOutcome(event) !== query.status) return false;
    if (query.modelId && !(event.modelId ?? '').toLowerCase().includes(query.modelId)) return false;
    if (query.minDurationMs !== undefined && (event.durationMs ?? 0) < query.minDurationMs) return false;

    if (query.free) {
      const haystack = [
        event.title,
        event.message,
        event.type,
        event.entityType,
        event.modelId,
        event.runtime,
        event.error,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query.free)) return false;
    }
    return true;
  });
}

function facetEvents(
  events: ActivityEventLike[],
  filters: ActivityFilters,
  query: ActivityQuery,
  preset: ActivityPreset,
  skip: ActivityFacetKey,
): ActivityEventLike[] {
  return applyActivityFilters(events, { ...filters, [skip]: [] }, query, preset);
}

function countBy<T>(items: T[], key: (item: T) => string | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const value = key(item);
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

/**
 * Facet options, counted with their own facet skipped.
 *
 * That is what makes the counts useful: ticking “Text” must not reduce every
 * other type's count to zero, or the user cannot see what else is available.
 */
export function facetCounts(
  events: ActivityEventLike[],
  filters: ActivityFilters,
  query: ActivityQuery,
  preset: ActivityPreset,
): ActivityFacets {
  const typeCounts = countBy(facetEvents(events, filters, query, preset, 'types'), (event) => event.type);
  const types = [...typeCounts.entries()]
    .map(([value, count]) => {
      const meta = typeMeta(value);
      return { value, label: meta.label, color: meta.color, count };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const statusSource = facetEvents(events, filters, query, preset, 'statuses');
  const statusCounts = countBy(statusSource, (event) => eventOutcome(event));
  const statuses = ACTIVITY_STATUS_ORDER.filter((status) => (statusCounts.get(status) ?? 0) > 0).map((status) => ({
    value: status,
    label: ACTIVITY_STATUS_META[status].label,
    color: ACTIVITY_STATUS_META[status].color,
    count: statusCounts.get(status) ?? 0,
  }));

  const modelCounts = countBy(facetEvents(events, filters, query, preset, 'models'), (event) => event.modelId);
  const models = [...modelCounts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const entityCounts = countBy(
    facetEvents(events, filters, query, preset, 'entities'),
    (event) => event.entityType ?? 'unknown',
  );
  const entities = [...entityCounts.entries()]
    .map(([value, count]) => ({ value, label: value === 'unknown' ? 'Unknown' : value, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const projectCounts = countBy(facetEvents(events, filters, query, preset, 'projects'), (event) => event.projectId);
  const projects = [...projectCounts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const environmentCounts = countBy(
    facetEvents(events, filters, query, preset, 'environments'),
    (event) => event.environment,
  );
  const environments = [...environmentCounts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  return { types, statuses, models, entities, projects, environments };
}

/** The drawer's “Open in …” destination, or null when nothing owns the entity. */
export function entityTarget(event: ActivityEventLike): ActivityEntityTarget | null {
  return entityView(event.entityType, event.type);
}

/** How many rows carry each optional figure, so every card can state coverage. */
export function coverageOf(events: ActivityEventLike[]): ActivityCoverage {
  return {
    total: events.length,
    withStatus: events.filter((event) => event.status !== undefined).length,
    withDuration: events.filter((event) => typeof event.durationMs === 'number').length,
    withTokens: events.filter((event) => event.tokens !== undefined).length,
    withModel: events.filter((event) => Boolean(event.modelId)).length,
    withCost: events.filter((event) => typeof event.cost?.amount === 'number').length,
    withProject: events.filter((event) => Boolean(event.projectId)).length,
    withEnvironment: events.filter((event) => Boolean(event.environment)).length,
  };
}

/** Completion tokens when reported, falling back to the total the runtime sent. */
export function tokenTotal(event: ActivityEventLike): number {
  return event.tokens?.completion ?? event.tokens?.total ?? 0;
}

/** Nearest-rank percentile. Null for an empty list — never zero. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[index] ?? null;
}

/** Percentage change, or null when there is no baseline to compare against. */
export function percentDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function successRate(events: ActivityEventLike[]): number | null {
  const measured = events.filter((event) => event.status !== undefined);
  if (measured.length === 0) return null;
  return (measured.filter((event) => event.status === 'success').length / measured.length) * 100;
}

/** The six KPI cards, each derived from the same rows the log shows. */
export function activityKpis(
  buckets: ActivityBucket[],
  current: ActivityEventLike[],
  previous: ActivityEventLike[],
): ActivityKpi[] {
  const coverage = coverageOf(current);
  const durations = current
    .map((event) => event.durationMs)
    .filter((value): value is number => typeof value === 'number');
  const previousDurations = previous
    .map((event) => event.durationMs)
    .filter((value): value is number => typeof value === 'number');
  const p50 = percentile(durations, 0.5);
  const p95 = percentile(durations, 0.95);
  const previousP95 = percentile(previousDurations, 0.95);
  const errors = current.filter((event) => eventOutcome(event) === 'error');
  const previousErrors = previous.filter((event) => eventOutcome(event) === 'error');
  const tokens = sum(current.map(tokenTotal));
  const previousTokens = sum(previous.map(tokenTotal));
  const cost = sum(current.map((event) => event.cost?.amount ?? 0));
  const rate = successRate(current);
  const previousRate = successRate(previous);

  const series = (pick: (bucket: ActivityBucket) => number) => buckets.map(pick);

  return [
    {
      id: 'total',
      label: 'Total events',
      value: formatCount(coverage.total),
      detail: `${formatCount(previous.length)} in the previous window`,
      delta: percentDelta(coverage.total, previous.length),
      series: series((bucket) => bucket.events.length),
      color: 'var(--accent)',
    },
    {
      id: 'success',
      label: 'Success rate',
      value: rate === null ? '—' : `${rate.toFixed(1)}%`,
      detail:
        rate === null ? 'No event reports a status yet' : `${coverage.withStatus} of ${coverage.total} report a status`,
      delta: rate === null || previousRate === null ? null : percentDelta(rate, previousRate),
      series: series((bucket) => successRate(bucket.events) ?? 0),
      color: 'var(--green)',
    },
    {
      id: 'errors',
      label: 'Errors',
      value: formatCount(errors.length),
      detail: `of ${formatCount(coverage.total)} events`,
      delta: percentDelta(errors.length, previousErrors.length),
      inverse: true,
      series: series((bucket) => bucket.events.filter((event) => eventOutcome(event) === 'error').length),
      color: 'var(--red)',
    },
    {
      id: 'duration',
      label: 'Duration p50 / p95',
      value: p50 === null ? '—' : formatDuration(p50),
      ...(p95 === null ? {} : { sub: `/ ${formatDuration(p95)}` }),
      detail:
        durations.length === 0 ? 'No event recorded a duration' : `${durations.length} of ${coverage.total} measured`,
      delta: p95 === null || previousP95 === null ? null : percentDelta(p95, previousP95),
      inverse: true,
      series: series(
        (bucket) =>
          percentile(
            bucket.events
              .map((event) => event.durationMs)
              .filter((value): value is number => typeof value === 'number'),
            0.5,
          ) ?? 0,
      ),
      color: 'var(--accent-2)',
    },
    {
      id: 'tokens',
      label: 'Tokens processed',
      value: coverage.withTokens === 0 ? '—' : formatCount(tokens),
      detail:
        coverage.withTokens === 0
          ? 'No event reports token counts'
          : `${coverage.withTokens} of ${coverage.total} reported tokens`,
      delta: coverage.withTokens === 0 ? null : percentDelta(tokens, previousTokens),
      series: series((bucket) => sum(bucket.events.map(tokenTotal))),
      color: 'var(--amber)',
    },
    {
      id: 'cost',
      label: 'Recorded cost',
      value: coverage.withCost === 0 ? '—' : `$${cost.toFixed(2)}`,
      detail:
        coverage.withCost === 0
          ? 'No event recorded a cost'
          : `${coverage.withCost} of ${coverage.total} recorded a cost`,
      delta: coverage.withCost === 0 ? null : percentDelta(cost, sum(previous.map((event) => event.cost?.amount ?? 0))),
      series: series((bucket) => sum(bucket.events.map((event) => event.cost?.amount ?? 0))),
      color: 'var(--blue)',
    },
  ];
}

const LATENCY_BUCKETS: ReadonlyArray<{ label: string; max: number }> = [
  { label: '<100 ms', max: 100 },
  { label: '<500 ms', max: 500 },
  { label: '<1 s', max: 1000 },
  { label: '<3 s', max: 3000 },
  { label: '<10 s', max: 10_000 },
  { label: '10 s+', max: Number.POSITIVE_INFINITY },
];

/** Measured-duration histogram; events with no duration are omitted, not zeroed. */
export function latencyBuckets(events: ActivityEventLike[]): Array<{ label: string; count: number }> {
  const counts = LATENCY_BUCKETS.map(() => 0);
  for (const event of events) {
    if (typeof event.durationMs !== 'number') continue;
    const duration = event.durationMs;
    const index = LATENCY_BUCKETS.findIndex((bucket) => duration < bucket.max);
    const target = index === -1 ? LATENCY_BUCKETS.length - 1 : index;
    counts[target] = (counts[target] ?? 0) + 1;
  }
  return LATENCY_BUCKETS.map((bucket, index) => ({ label: bucket.label, count: counts[index] ?? 0 }));
}

/** Failure messages grouped by text, most frequent first. */
export function groupTopErrors(events: ActivityEventLike[], limit = 4): ActivityErrorGroup[] {
  const groups = new Map<string, { count: number; lastSeen: string }>();
  for (const event of events) {
    const message = event.error ?? (eventOutcome(event) === 'error' ? event.message : '');
    if (!message) continue;
    const existing = groups.get(message);
    if (existing) {
      existing.count += 1;
      if (event.createdAt > existing.lastSeen) existing.lastSeen = event.createdAt;
    } else {
      groups.set(message, { count: 1, lastSeen: event.createdAt });
    }
  }

  return [...groups.entries()]
    .map(([message, group]) => ({ message, ...group }))
    .sort((a, b) => b.count - a.count || b.lastSeen.localeCompare(a.lastSeen))
    .slice(0, limit);
}

/** Request counts per model/runtime pair, most used first. */
export function modelCounts(events: ActivityEventLike[], limit = 6): ActivityModelCount[] {
  const groups = new Map<string, ActivityModelCount>();
  for (const event of events) {
    if (!event.modelId) continue;
    const key = `${event.modelId}\u0000${event.runtime ?? ''}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, {
        modelId: event.modelId,
        ...(event.runtime ? { runtime: event.runtime } : {}),
        count: 1,
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Sort the visible log. The input order is the server's newest-first order. */
export function sortActivity(
  events: ActivityEventLike[],
  key: ActivitySortKey,
  direction: 1 | -1,
): ActivityEventLike[] {
  const value = (event: ActivityEventLike): string | number => {
    switch (key) {
      case 'time':
        return Date.parse(event.createdAt) || 0;
      case 'type':
        return event.type;
      case 'title':
        return event.title;
      case 'duration':
        return event.durationMs ?? 0;
      case 'tokens':
        return tokenTotal(event);
    }
  };

  // A row with no measurement sorts last in either direction: treating it as
  // zero would put it first ascending, which reads as "instant".
  const unmeasured = (event: ActivityEventLike): boolean =>
    key === 'duration' ? event.durationMs === undefined : key === 'tokens' ? event.tokens === undefined : false;

  return [...events].sort((left, right) => {
    const leftMissing = unmeasured(left);
    const rightMissing = unmeasured(right);
    if (leftMissing || rightMissing) {
      if (leftMissing && rightMissing) return 0;
      return leftMissing ? 1 : -1;
    }

    const a = value(left);
    const b = value(right);
    const comparison = typeof a === 'string' ? a.localeCompare(String(b)) : a - Number(b);
    return comparison * direction;
  });
}

export function formatDuration(ms: number): string {
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)} min`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(Math.round(value));
}

export function formatCost(event: ActivityEventLike): string {
  const amount = event.cost?.amount;
  if (typeof amount !== 'number') return '—';
  return `$${amount.toFixed(amount < 0.01 ? 4 : 2)} ${event.cost?.currency ?? 'USD'}`;
}

export function formatActivityTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}
