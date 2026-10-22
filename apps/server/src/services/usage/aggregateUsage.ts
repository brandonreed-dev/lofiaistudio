import type {
  DashboardMetrics,
  DashboardSeries,
  DashboardTotals,
  DashboardWindow,
  Modality,
  ModelUsageRow,
  TokenCoverage,
  UsageEvent,
} from '@lofiaistudio/shared';
import { dashboardBucketIndex, dashboardPreviousBucketIndex } from '@lofiaistudio/shared';

/**
 * Pure aggregation of usage rows into the Dashboard's metrics payload.
 *
 * Kept free of repositories so it can be tested with plain fixtures. The route
 * reads `usageEventRepository.list()` and hands it here together with the
 * window the shared `dashboardWindow()` computed.
 *
 * Rules worth knowing:
 * - a request counts once, whether it completed or failed; `errors` is the
 *   subset that failed;
 * - `assets` is the sum of produced units (text events leave `units` unset);
 * - `tokens` is the sum of **reported** completion counts — absent counts add
 *   nothing, and `tokenCoverage` says how much of the traffic reported;
 * - model rows and the heatmap are current-window only; the previous window is
 *   used for the comparison series and totals.
 */

const MODALITIES: readonly Modality[] = ['text', 'image', 'audio', 'video', '3d'];

function emptySeries(bucketCount: number): DashboardSeries {
  const array = () => Array.from({ length: bucketCount }, () => 0);
  return {
    requests: Object.fromEntries(MODALITIES.map((modality) => [modality, array()])) as Record<Modality, number[]>,
    computeMs: Object.fromEntries(MODALITIES.map((modality) => [modality, array()])) as Record<Modality, number[]>,
    assets: Object.fromEntries(MODALITIES.map((modality) => [modality, array()])) as Record<Modality, number[]>,
    tokens: Object.fromEntries(MODALITIES.map((modality) => [modality, array()])) as Record<Modality, number[]>,
  };
}

function emptyTotals(): DashboardTotals {
  return { requests: 0, errors: 0, computeMs: 0, assets: 0, tokens: 0 };
}

/** Add to one bucket, tolerating `noUncheckedIndexedAccess` on the array. */
function addToSeries(series: Record<Modality, number[]>, modality: Modality, index: number, value: number): void {
  const buckets = series[modality]!;
  buckets[index] = (buckets[index] ?? 0) + value;
}

export interface UsageAggregateInput {
  events: UsageEvent[];
  window: DashboardWindow;
  tzOffsetMinutes: number;
  /** Earliest usage row ever recorded, when the caller knows it. */
  usageSince?: string;
}

/**
 * Everything the metrics payload carries except the range and the agent block.
 *
 * `agents` is omitted because it is aggregated from a *different* collection
 * (`agentRuns`, via `aggregateAgentRuns`) — the route composes the two, and keeping
 * them out of each other's return types is what stops one silently overwriting the
 * other.
 */
export type DashboardMetricsBody = Omit<DashboardMetrics, 'range' | 'agents'>;

interface ModelAccumulator {
  modelId: string;
  runtime?: string;
  modality: Modality;
  requests: number;
  errors: number;
  latencyMs: number;
  latencyCount: number;
  tokens: number;
  tokenMs: number;
  lastUsedAt?: string;
}

function toModelRow(entry: ModelAccumulator): ModelUsageRow {
  const seconds = entry.tokenMs / 1000;
  return {
    modelId: entry.modelId,
    ...(entry.runtime ? { runtime: entry.runtime } : {}),
    modality: entry.modality,
    requests: entry.requests,
    errors: entry.errors,
    avgLatencyMs: entry.latencyCount > 0 ? Math.round(entry.latencyMs / entry.latencyCount) : null,
    tokens: entry.tokens,
    tokensPerSecond: entry.tokens > 0 && seconds > 0 ? Math.round((entry.tokens / seconds) * 100) / 100 : null,
    ...(entry.lastUsedAt ? { lastUsedAt: entry.lastUsedAt } : {}),
  };
}

export function aggregateUsage(input: UsageAggregateInput): DashboardMetricsBody {
  const { events, window, tzOffsetMinutes, usageSince } = input;
  const bucketCount = window.bucketStarts.length;
  const series = emptySeries(bucketCount);
  const previousSeries = emptySeries(bucketCount);
  const totals = emptyTotals();
  const previousTotals = emptyTotals();
  const heatmap: number[][] = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  const models = new Map<string, ModelAccumulator>();
  const textRuntimes = new Set<string>();
  const reportingRuntimes = new Set<string>();
  let textRequests = 0;
  let textRequestsWithTokens = 0;

  for (const event of events) {
    const currentIndex = dashboardBucketIndex(event.createdAt, window, tzOffsetMinutes);
    const previousIndex =
      currentIndex === null ? dashboardPreviousBucketIndex(event.createdAt, window, tzOffsetMinutes) : null;
    const index = currentIndex ?? previousIndex;
    if (index === null) continue;

    const inCurrent = currentIndex !== null;
    const targetSeries = inCurrent ? series : previousSeries;
    const targetTotals = inCurrent ? totals : previousTotals;
    const modality = event.modality;

    addToSeries(targetSeries.requests, modality, index, 1);
    targetTotals.requests += 1;
    if (event.status === 'failed') targetTotals.errors += 1;

    const duration = event.durationMs;
    if (duration !== undefined) {
      addToSeries(targetSeries.computeMs, modality, index, duration);
      targetTotals.computeMs += duration;
    }
    if (event.units !== undefined) {
      addToSeries(targetSeries.assets, modality, index, event.units);
      targetTotals.assets += event.units;
    }
    const completionTokens = event.tokens?.completion;
    // The KPI is completion tokens, so a count that reported only `total` is not
    // treated as coverage here — the figure and the caption stay consistent.
    const reportedTokens = completionTokens;
    if (completionTokens !== undefined) {
      addToSeries(targetSeries.tokens, modality, index, completionTokens);
      targetTotals.tokens += completionTokens;
    }

    if (!inCurrent) continue;

    const time = Date.parse(event.createdAt);
    const local = new Date(time - tzOffsetMinutes * 60_000);
    heatmap[local.getUTCDay()]![local.getUTCHours()]! += 1;

    if (modality === 'text') {
      textRequests += 1;
      const runtime = event.runtime ?? 'unknown';
      textRuntimes.add(runtime);
      if (reportedTokens !== undefined) {
        textRequestsWithTokens += 1;
        reportingRuntimes.add(runtime);
      }
    }

    if (!event.modelId) continue;

    const key = `${event.runtime ?? ''}:${event.modelId}`;
    let entry = models.get(key);
    if (!entry) {
      entry = {
        modelId: event.modelId,
        ...(event.runtime ? { runtime: event.runtime } : {}),
        modality,
        requests: 0,
        errors: 0,
        latencyMs: 0,
        latencyCount: 0,
        tokens: 0,
        tokenMs: 0,
      };
      models.set(key, entry);
    }
    entry.requests += 1;
    if (event.status === 'failed') entry.errors += 1;
    if (duration !== undefined) {
      entry.latencyMs += duration;
      entry.latencyCount += 1;
    }
    if (completionTokens !== undefined) {
      entry.tokens += completionTokens;
      if (duration !== undefined) entry.tokenMs += duration;
    }
    if (!entry.lastUsedAt || event.createdAt > entry.lastUsedAt) entry.lastUsedAt = event.createdAt;
  }

  const max = heatmap.reduce((highest, row) => Math.max(highest, ...row), 0);
  const tokenCoverage: TokenCoverage = {
    textRequests,
    textRequestsWithTokens,
    textRuntimes: [...textRuntimes].sort(),
    reportingRuntimes: [...reportingRuntimes].sort(),
  };

  return {
    window,
    series,
    previousSeries,
    totals,
    previousTotals,
    models: [...models.values()].map(toModelRow).sort((a, b) => b.requests - a.requests),
    heatmap: { counts: heatmap, max },
    tokenCoverage,
    ...(usageSince ? { usageSince } : {}),
  };
}
