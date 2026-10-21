import { useQuery } from '@tanstack/react-query';
import type { SystemResources } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Host RAM/CPU/disk for the Dashboard's Resources card.
 *
 * The browser cannot read the host's memory or filesystem, so these come from
 * the server. The sample is short-lived (CPU and free space move), and the
 * Dashboard already refreshes its other figures every 30s.
 */
export const systemKeys = {
  resources: ['system-resources'] as const,
};

export function useSystemResources(options: { live?: boolean } = {}) {
  return useQuery({
    queryKey: systemKeys.resources,
    queryFn: () => api<SystemResources>('/api/system/resources'),
    refetchInterval: options.live ? 30_000 : false,
    staleTime: 15_000,
  });
}
