import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RuntimeStatus } from '@lofiaistudio/shared';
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
