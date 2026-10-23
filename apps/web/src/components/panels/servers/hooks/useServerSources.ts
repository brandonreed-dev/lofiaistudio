import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ProviderDescriptor } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { useRuntimes, useRuntimeEvents, useRuntimeSupervisor } from '@/lib/queries/runtimes';
import { useDashboardMetrics } from '@/lib/queries/orchestration';
import { useSystemResources } from '@/lib/queries/system';
import { useModelStore } from '@/stores';
import {
  buildServerRows,
  filterServerRows,
  serverConflicts,
  serverDependencies,
  serverImpacts,
  serverKpis,
  serverStatusCounts,
  type ServerSources,
} from '../serversHelpers';
import type { ServerRow } from '../types';

/**
 * Every provider, local and cloud, with no modality filter.
 *
 * `useProviders(modality)` is the panels' provider picker; this one read is the *capability*
 * source — a runtime's `supportedModalities` is how the panel knows Ollama serves text and
 * ComfyUI serves images, whether or not either is online right now.
 */
export function useAllProviders() {
  return useQuery({
    queryKey: ['providers', 'all'],
    queryFn: () => api<ProviderDescriptor[]>('/api/providers'),
  });
}

/**
 * The panel's one read surface.
 *
 * Five existing queries — the runtimes list, the supervisor snapshot, the recorded
 * transitions, the provider directory, the usage metrics and the host resources — merged
 * into rows, figures and the three derived views. Each is the query its own panel already
 * uses, so opening Servers costs no new endpoint and React Query dedupes whatever is cached.
 *
 * A source that fails contributes nothing rather than blanking the page: the runtimes list is
 * the only one the panel cannot draw without, which is why the panel gates on it alone.
 */
export function useServerSources() {
  const runtimes = useRuntimes();
  const supervisor = useRuntimeSupervisor();
  const events = useRuntimeEvents();
  const providers = useAllProviders();
  const metrics = useDashboardMetrics('7d');
  const resources = useSystemResources();
  const selectedProvider = useModelStore((state) => state.selectedProvider);

  const sources: ServerSources = useMemo(
    () => ({
      runtimes: runtimes.data ?? [],
      ...(supervisor.data === undefined ? {} : { supervisor: supervisor.data }),
      providers: providers.data ?? [],
      ...(metrics.data === undefined ? {} : { metrics: metrics.data }),
      ...(resources.data === undefined ? {} : { resources: resources.data }),
      events: events.data ?? [],
      selectedProviders: selectedProvider,
    }),
    [runtimes.data, supervisor.data, providers.data, metrics.data, resources.data, events.data, selectedProvider],
  );

  const rows: ServerRow[] = useMemo(() => buildServerRows(sources), [sources]);
  const kpis = useMemo(() => serverKpis(rows, sources), [rows, sources]);
  const counts = useMemo(() => serverStatusCounts(rows), [rows]);
  const conflicts = useMemo(() => serverConflicts(rows), [rows]);
  const dependencies = useMemo(() => serverDependencies(rows, selectedProvider), [rows, selectedProvider]);
  const impacts = useMemo(() => serverImpacts(rows, dependencies), [rows, dependencies]);

  const refetch = async (): Promise<void> => {
    await Promise.all([runtimes.refetch(), supervisor.refetch(), events.refetch()]);
  };

  return {
    rows,
    kpis,
    counts,
    conflicts,
    dependencies,
    impacts,
    /** The recorded transitions, newest first — what the Activity tab lists. */
    events: sources.events,
    /** The host readings, for the hardware row. */
    resources: resources.data,
    /** The supervisor's own flag: when false the panel hides Start/Stop. */
    supervisionEnabled: sources.supervisor?.enabled ?? false,
    loading: runtimes.isLoading && !runtimes.data,
    error: runtimes.error,
    refetch,
    filter: filterServerRows,
  };
}
