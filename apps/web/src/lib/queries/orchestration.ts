import { useQuery, keepPreviousData } from '@tanstack/react-query';
import type { ActivityEvent, DashboardMetrics, DashboardRange, DashboardSummary } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Dashboard aggregates and the activity log — server state, so they live in the query
 * cache rather than in `orchestrationStore`.
 *
 * Both used to be loaded by the store's `loadAll()` (nine requests in one Promise.all,
 * including the collections that are still the store's business) and, for the dashboard,
 * by a second `loadSummary()` that re-fetched the same three endpoints. Each view now
 * asks for what it renders, and the activity filters are part of the cache key, so
 * changing a filter is a new query rather than a full reload of unrelated data.
 */

export const orchestrationKeys = {
  /** `params` is folded into the key, so each filter combination caches separately. */
  activity: (search: string) => ['activity', search] as const,
  // The project is part of the key: a scoped read must not be served from the studio-wide cache entry
  // (or vice versa), which is exactly what a fixed key would do once two panels share one query.
  summary: (project?: string) => ['dashboard-summary', project ?? ''] as const,
  metrics: (range: DashboardRange, tzOffsetMinutes: number, project?: string) =>
    ['dashboard-metrics', range, tzOffsetMinutes, project ?? ''] as const,
};

/** Serialise activity filters the way the endpoint expects (empty values dropped). */
export function activitySearch(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  return query.toString();
}

/**
 * The activity log (`GET /api/activity`), optionally filtered.
 *
 * One window is fetched per range and every facet is applied client-side, so a
 * filter click cannot disagree with the counts beside it and costs no request.
 * `live` polls because the server has no activity push (the Dashboard's feed
 * makes the same trade at 30 s; this one is opt-in and faster).
 */
export function useActivity(params: Record<string, string | undefined> = {}, options: { live?: boolean } = {}) {
  const search = activitySearch(params);

  return useQuery({
    queryKey: orchestrationKeys.activity(search),
    queryFn: () => api<ActivityEvent[]>(`/api/activity${search ? `?${search}` : ''}`),
    refetchInterval: options.live ? 10_000 : false,
    // Changing the range keeps the previous rows on screen while the new window
    // loads, instead of blanking the panel and reflowing five cards.
    placeholderData: keepPreviousData,
  });
}

/**
 * Dashboard counts, recent runs and recent activity (`GET /api/dashboard/summary`).
 *
 * `live` polls while the Dashboard is mounted: the activity feed has no
 * WebSocket frame, so a 30-second refresh is the honest way to keep it current.
 * Other callers keep the default (no polling).
 */
export function useDashboardSummary(options: { live?: boolean; project?: string } = {}) {
  const project = options.project?.trim() || undefined;
  return useQuery({
    queryKey: orchestrationKeys.summary(project),
    queryFn: () =>
      api<DashboardSummary>(`/api/dashboard/summary${project ? `?project=${encodeURIComponent(project)}` : ''}`),
    refetchInterval: options.live ? 30_000 : false,
  });
}

/**
 * Usage analytics for a range (`GET /api/dashboard/metrics`).
 *
 * The browser's UTC offset is part of the request so the server buckets by the
 * user's local days rather than the server process's timezone.
 */
export function useDashboardMetrics(range: DashboardRange, project?: string) {
  const tzOffsetMinutes = new Date().getTimezoneOffset();
  const scope = project?.trim() || undefined;

  return useQuery({
    queryKey: orchestrationKeys.metrics(range, tzOffsetMinutes, scope),
    queryFn: () =>
      api<DashboardMetrics>(
        `/api/dashboard/metrics?range=${encodeURIComponent(range)}&tzOffset=${tzOffsetMinutes}${
          scope ? `&project=${encodeURIComponent(scope)}` : ''
        }`,
      ),
    refetchInterval: 30_000,
  });
}
