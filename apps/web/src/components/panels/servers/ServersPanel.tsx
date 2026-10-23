import { useCallback, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { RUNTIME_SERVICES, type RuntimeDiscoveryRow } from '@lofiaistudio/shared';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useSettings, useUpdateSettings } from '@/lib/queries/settings';
import { useServersStore } from '@/stores/serversStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useServerActions } from './hooks/useServerActions';
import { useServerDraft } from './hooks/useServerDraft';
import { useServerSources } from './hooks/useServerSources';
import { useRuntimeLogs } from './hooks/useRuntimeLogs';
import { useServersHotkeys } from './hooks/useServersHotkeys';
import { eventsForService } from './serversHelpers';
import { ServersHeader } from './parts/ServersHeader';
import { ServerKpiRow } from './parts/ServerKpiRow';
import { ServerHardwareRow } from './parts/ServerHardwareRow';
import { ServerTabs } from './parts/ServerTabs';
import { ServerFilterBar } from './parts/runtimes/ServerFilterBar';
import { ServerGrid } from './parts/runtimes/ServerGrid';
import { ServerDependencyView } from './parts/dependencies/ServerDependencyView';
import { ServerActivityView } from './parts/activity/ServerActivityView';
import { DiscoveryDialog } from './parts/DiscoveryDialog';
import { ServerLightbox } from './parts/lightbox/ServerLightbox';
import type { ServerLightboxTab, ServerRow } from './types';

/**
 * The Servers panel.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the open lightbox, its tab and
 * the discovery dialog are the only state that crosses components. Everything else is a hook
 * called once and handed down, or a derived value from `useServerSources` — so the KPI row,
 * the cards, the dependency view and the incidents figure cannot disagree.
 *
 * **What is real, and what is not.** Health, process state, logs, transitions, models,
 * per-service usage and the host readings are all measured. Start/Stop/Restart and Logs exist
 * only where a supervisor could own the process, and every control that cannot act is absent
 * rather than inert — `docs/servers.md` lists each one.
 */
export function ServersPanel() {
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const searchRef = useRef<HTMLInputElement>(null);

  const tab = useServersStore((state) => state.tab);
  const filters = useServersStore((state) => state.filters);
  const openService = useServersStore((state) => state.openService);
  const setTab = useServersStore((state) => state.setTab);
  const setFilters = useServersStore((state) => state.setFilters);
  const resetFilters = useServersStore((state) => state.resetFilters);
  const setOpenService = useServersStore((state) => state.setOpenService);

  const [lightboxTab, setLightboxTab] = useState<ServerLightboxTab>('overview');
  const [showDiscovery, setShowDiscovery] = useState(false);

  const sources = useServerSources();
  const actions = useServerActions();
  const draftApi = useServerDraft(openService as ServerRow['service'] | null, settings.data);
  // Only the Logs tab reads the tail, so only the Logs tab polls it.
  const logs = useRuntimeLogs(openService as ServerRow['service'] | null, { enabled: lightboxTab === 'logs' });

  const visibleRows = useMemo(() => sources.filter(sources.rows, filters), [sources, filters]);
  const openRow = sources.rows.find((row) => row.service === openService);
  const openEvents = useMemo(
    () => (openRow ? eventsForService(sources.events, openRow.service) : []),
    [openRow, sources.events],
  );

  const closeTopmost = useCallback(() => {
    if (openService) setOpenService(null);
    else if (showDiscovery) setShowDiscovery(false);
  }, [openService, setOpenService, showDiscovery]);

  useServersHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onReconnect: actions.reconnectAll,
    onTab: setTab,
    onEscape: closeTopmost,
  });

  /** Point a service at a discovered address — the same write the Configure tab makes. */
  const applyDiscoveredEndpoint = useCallback(
    async (row: RuntimeDiscoveryRow) => {
      const key = RUNTIME_SERVICES[row.service].endpointKey;
      if (!key) return;
      try {
        await updateSettings.mutateAsync({ runtimes: { ...(settings.data?.runtimes ?? {}), [key]: row.url } });
        pushToast(`${row.label} pointed at ${row.url}`);
      } catch (error) {
        pushToast(error instanceof Error ? error.message : 'Could not save the endpoint');
      }
    },
    [updateSettings, settings.data, pushToast],
  );

  if (sources.loading) return <LoadingState />;
  if (sources.error) {
    return (
      <ErrorState
        title="Could not read the runtimes"
        message="The runtime list did not respond."
        onRetry={() => void sources.refetch()}
      />
    );
  }

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      {actions.dialog.dialog}

      <ServersHeader
        onDiscover={() => setShowDiscovery(true)}
        onReconnect={actions.reconnectAll}
        reconnecting={actions.reconnecting}
      />

      <ServerKpiRow kpis={sources.kpis} />
      <ServerHardwareRow resources={sources.resources} rows={sources.rows} />

      {sources.conflicts.map((conflict) => (
        <div
          key={conflict.url}
          role="status"
          className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--amber)] bg-[rgba(217,130,43,0.12)] px-3.5 py-2.5 text-[13px] text-[var(--amber)]"
        >
          <AlertTriangle size={15} aria-hidden="true" />
          <span>
            <b className="text-[var(--text-0)]">Port conflict:</b>{' '}
            {conflict.services.map((entry) => entry.label).join(' and ')} are both set to {conflict.url}. Only one can
            run at a time.
          </span>
          <span className="flex-1" />
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[12.5px] font-semibold text-[var(--text-0)]"
            onClick={() => {
              setOpenService(conflict.services[conflict.services.length - 1]!.service);
              setLightboxTab('configure');
            }}
          >
            Change port…
          </button>
        </div>
      ))}

      <ServerTabs
        tab={tab}
        onTab={setTab}
        serverCount={sources.rows.length}
        brokenCount={sources.impacts.length}
        eventCount={sources.events.length}
      />

      {tab === 'runtimes' && (
        <>
          <ServerFilterBar
            filters={filters}
            counts={sources.counts}
            onFilters={setFilters}
            onReset={resetFilters}
            searchRef={searchRef}
          />
          <ServerGrid
            rows={visibleRows}
            busyService={actions.busyService}
            testResults={actions.testResults}
            supervisionEnabled={sources.supervisionEnabled}
            onOpen={(service, nextTab) => {
              setOpenService(service);
              setLightboxTab(nextTab);
            }}
            onStart={actions.startService}
            onStop={actions.stopService}
            onRestart={actions.restartService}
            onTest={(row) => void actions.testService(row.service, row.endpoint)}
            onClearFilters={resetFilters}
          />
        </>
      )}

      {tab === 'dependencies' && (
        <ServerDependencyView
          rows={sources.rows}
          dependencies={sources.dependencies}
          impacts={sources.impacts}
          onOpen={(service) => {
            setOpenService(service);
            setLightboxTab('overview');
          }}
        />
      )}

      {tab === 'activity' && (
        <ServerActivityView
          events={sources.events}
          onOpen={(service) => {
            setOpenService(service);
            setLightboxTab('overview');
          }}
        />
      )}

      {openRow && (
        <ServerLightbox
          row={openRow}
          tab={lightboxTab}
          events={openEvents}
          supervisionEnabled={sources.supervisionEnabled}
          actions={actions}
          draftApi={draftApi}
          logs={logs}
          onTab={setLightboxTab}
          onClose={() => setOpenService(null)}
        />
      )}

      {showDiscovery && (
        <DiscoveryDialog
          onClose={() => setShowDiscovery(false)}
          onUse={(row) => void applyDiscoveredEndpoint(row)}
          using={updateSettings.isPending}
        />
      )}
    </div>
  );
}
