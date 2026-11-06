import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  RuntimeDiscoveryRow,
  RuntimeEvent,
  RuntimeLogPage,
  RuntimeProbeResult,
  RuntimeServiceId,
  RuntimeStatus,
  SupervisorSnapshot,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Runtime status: server state, so it lives in the query cache rather than Zustand.
 *
 * The store this replaced held `runtimes`, `isLoading`, `error` and two fetchers — a
 * hand-rolled cache with one copy per subscriber, where every panel that mounted
 * refetched. The cache, the in-flight flag and the error are now the query's, shared by
 * whoever asks.
 */

export const runtimeKeys = {
  all: ['runtimes'] as const,
  /** Process state per service, and whether supervision is on at all. */
  supervisor: ['runtimes', 'supervisor'] as const,
  /** Recorded lifecycle transitions, optionally for one service. */
  events: (service?: string) => ['runtimes', 'events', service ?? 'all'] as const,
  /** Captured output for one service, from a cursor. */
  logs: (service: string, since: number, tick: number) => ['runtimes', 'logs', service, since, tick] as const,
};

/** The runtime status list. */
export function useRuntimes() {
  return useQuery({
    queryKey: runtimeKeys.all,
    queryFn: () => api<RuntimeStatus[]>('/api/runtimes'),
  });
}

/**
 * Connect/refresh the runtimes.
 *
 * The endpoint returns the refreshed list, so the result seeds the cache directly rather
 * than triggering a second round trip.
 */
export function useConnectRuntimes() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api<RuntimeStatus[]>('/api/runtimes/connect', { method: 'POST' }),
    onSuccess: (runtimes) => queryClient.setQueryData(runtimeKeys.all, runtimes),
  });
}

/**
 * Process state per **service** — a different question from `useRuntimes`'s health probe.
 *
 * `enabled: false` means `LOFIAISTUDIO_SUPERVISOR` is off, and the panel must then hide
 * Start/Stop rather than offer controls the server would refuse with a 503.
 */
export function useRuntimeSupervisor() {
  return useQuery({
    queryKey: runtimeKeys.supervisor,
    queryFn: () => api<SupervisorSnapshot>('/api/runtimes/supervisor'),
  });
}

/** The recorded lifecycle transitions, newest first. */
export function useRuntimeEvents(service?: string) {
  return useQuery({
    queryKey: runtimeKeys.events(service),
    queryFn: () =>
      api<RuntimeEvent[]>(`/api/runtimes/events${service ? `?service=${encodeURIComponent(service)}` : ''}`),
  });
}

/**
 * One page of a service's captured output, from a cursor.
 *
 * The cursor is part of the key, so each page is its own cache entry and a poller can append rather than
 * refetch the whole buffer. `enabled` is the caller's decision — a closed log panel asks for nothing.
 */
export function useRuntimeLogs(
  service: RuntimeServiceId | null,
  since: number,
  options: { enabled?: boolean; tick?: number } = {},
) {
  return useQuery({
    // `tick` is in the key so a poller's next request is its own cache entry rather than a re-read of
    // one the cache still considers fresh.
    queryKey: runtimeKeys.logs(service ?? '', since, options.tick ?? 0),
    queryFn: () =>
      api<RuntimeLogPage>(`/api/runtimes/${encodeURIComponent(service ?? '')}/logs?since=${String(since)}`),
    enabled: Boolean(service) && options.enabled !== false,
    // A log page is a snapshot of a buffer the server keeps; refetching it on focus would only re-read the
    // same lines. The panel's own poll is what advances the cursor.
    refetchOnWindowFocus: false,
  });
}

/**
 * Start, stop or restart one service.
 *
 * The response is the service's new state, and the invalidations refresh what the panel
 * shows next to it: the process state, the adapter health (a service that just started may
 * now answer), and the recorded transitions (a start writes one).
 */
export function useRuntimeProcessAction(action: 'start' | 'stop' | 'restart') {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (service: RuntimeServiceId) => api(`/api/runtimes/${service}/${action}`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: runtimeKeys.supervisor });
      void queryClient.invalidateQueries({ queryKey: runtimeKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['runtimes', 'events'] });
    },
  });
}

/** Ask one URL whether anything is listening — server-side, so CORS cannot hide an answer. */
export function useProbeRuntime() {
  return useMutation({
    mutationFn: (url: string) =>
      api<RuntimeProbeResult>('/api/runtimes/probe', { method: 'POST', body: JSON.stringify({ url }) }),
  });
}

/** Probe every known local address, for the Auto-discover dialog. */
export function useDiscoverRuntimes() {
  return useMutation({
    mutationFn: () => api<RuntimeDiscoveryRow[]>('/api/runtimes/discover', { method: 'POST' }),
  });
}
