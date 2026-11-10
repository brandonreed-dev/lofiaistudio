import { useCallback, useMemo, useRef, useState } from 'react';
import { useAppDialog } from '@/components/ui/dialog';
import { ErrorState, LoadingState } from '@/components/ui/feedback';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useIntegrationsStore } from '@/stores/integrationsStore';
import { filterIntegrationRows, sortIntegrationRows } from './integrationHelpers';
import { integrationCopyPayload } from './integrationEditorHelpers';
import { useNavigate } from 'react-router-dom';
import { pathForView } from '@/routes/routePaths';
import { useIntegrationActions } from './hooks/useIntegrationActions';
import { useIntegrationSources } from './hooks/useIntegrationSources';
import { useIntegrationsHotkeys } from './hooks/useIntegrationsHotkeys';
import { IntegrationCategoryPills } from './parts/IntegrationCategoryPills';
import { IntegrationFilterBar } from './parts/IntegrationFilterBar';
import { IntegrationGrid } from './parts/IntegrationGrid';
import { IntegrationList } from './parts/IntegrationList';
import { IntegrationsHeader } from './parts/IntegrationsHeader';
import type { IntegrationActionId, IntegrationRow } from './types';

/**
 * Integrations panel root.
 *
 * A **directory over six sources** — cloud providers, local runtimes, mail accounts,
 * calendars, chat relays and the generic `integrations` collection — so every figure
 * and every control is derived from the source's own state rather than from a copy.
 * The panel used to be a cloud-API-key list wearing the Integrations name; the
 * six-source design is what makes the title true.
 *
 * The root owns only what crosses components: the open row lives in the orchestration
 * store (so `QuickDrawer` renders the editor at the app shell) and the view state
 * (layout, category, filters) lives in `integrationsStore`. Everything else is a hook
 * or a query. See `docs/integrations.md` and `docs/panel-refactor-pattern.md`.
 */
export function IntegrationsPanel() {
  const dialog = useAppDialog();
  const navigate = useNavigate();
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const openDrawer = useOrchestrationStore((state) => state.openDrawer);
  const actions = useIntegrationActions();
  const { directory, loading, refetch } = useIntegrationSources(actions.validations);

  const view = useIntegrationsStore((state) => state.view);
  const category = useIntegrationsStore((state) => state.category);
  const search = useIntegrationsStore((state) => state.search);
  const status = useIntegrationsStore((state) => state.status);
  const sort = useIntegrationsStore((state) => state.sort);
  const setView = useIntegrationsStore((state) => state.setView);
  const setCategory = useIntegrationsStore((state) => state.setCategory);
  const setSearch = useIntegrationsStore((state) => state.setSearch);
  const setStatus = useIntegrationsStore((state) => state.setStatus);
  const setSort = useIntegrationsStore((state) => state.setSort);
  const clearFilters = useIntegrationsStore((state) => state.clearFilters);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const [pinging, setPinging] = useState(false);

  const rows = useMemo(
    () => sortIntegrationRows(filterIntegrationRows(directory.rows, category, { search, status, sort }), sort),
    [category, directory.rows, search, sort, status],
  );

  const handleAction = useCallback(
    async (row: IntegrationRow, action: IntegrationActionId) => {
      switch (action) {
        case 'configure':
          openDrawer('integration', row.id, 'credentials');
          return;
        case 'validate':
          await actions.validate(row);
          return;
        case 'reconnect':
          await actions.reconnect(row);
          return;
        case 'connect':
          await actions.connect(row);
          return;
        case 'disconnect':
          await actions.disconnect(row);
          return;
        case 'sync':
          await actions.sync(row);
          return;
        case 'test':
          await actions.test(row);
          return;
        case 'discover':
          await actions.test(row, { discover: true });
          return;
        // The one thing a directory cannot do: be the panel. Each jump goes through `pathForView`, so
        // a route rename cannot leave these pointing at a dead path.
        case 'open-inbox':
          navigate(pathForView('inbox'));
          return;
        case 'open-chat':
          navigate(pathForView('chat'));
          return;
        case 'open-calendar':
          navigate(pathForView('calendar'));
          return;
        case 'open-socials':
          navigate(pathForView('socials'));
          return;
        case 'toggle':
          await actions.toggle(row, !(row.toggle?.checked ?? false));
          return;
        case 'copy': {
          const record = directory.records[row.id];
          if (!record) return;
          try {
            await navigator.clipboard.writeText(JSON.stringify(integrationCopyPayload(record), null, 2));
            pushToast('Copied the config (secrets omitted)');
          } catch {
            pushToast('Could not reach the clipboard');
          }
          return;
        }
        case 'remove': {
          const confirmed = await dialog.confirm({
            title: row.kind === 'cloud' ? `Remove the ${row.name} key?` : `Remove ${row.name}?`,
            message:
              row.kind === 'cloud'
                ? 'The stored API key is deleted. Requests that used this provider will fail until a new key is added.'
                : 'This deletes the record. Anything referencing it keeps its own copy.',
            confirmLabel: 'Remove',
            danger: true,
          });
          if (confirmed) await actions.remove(row);
          return;
        }
        default:
          return;
      }
    },
    [actions, dialog, directory.records, navigate, openDrawer, pushToast],
  );

  /**
   * "Ping all" re-probes the runtimes (one call for all of them) and validates every
   * stored cloud key. It deliberately does not touch the mailboxes, calendars or
   * relays: each of those has its own per-row action, and a bulk mailbox sync is not
   * what a button labelled "ping" should do.
   */
  const pingAll = useCallback(async () => {
    const targets = directory.rows.filter(
      (row) => row.kind === 'runtime' || (row.kind === 'cloud' && row.status === 'connected'),
    );
    if (targets.length === 0) return;
    setPinging(true);
    const runtime = targets.find((row) => row.kind === 'runtime');
    if (runtime) await actions.reconnect(runtime);
    for (const row of targets.filter((candidate) => candidate.kind === 'cloud')) {
      await actions.validate(row);
    }
    setPinging(false);
  }, [actions, directory.rows]);

  useIntegrationsHotkeys({
    onFocusSearch: () => searchRef.current?.focus(),
    onEscape: () => {
      if (search) clearFilters();
    },
  });

  return (
    <div className="mx-auto px-7 pt-6 pb-12">
      <IntegrationsHeader
        rows={directory.rows}
        pinging={pinging}
        onPingAll={() => void pingAll()}
        onConnect={() => openDrawer('integration')}
      />

      <IntegrationCategoryPills rows={directory.rows} category={category} onSelect={setCategory} />

      <IntegrationFilterBar
        search={search}
        status={status}
        sort={sort}
        view={view}
        resultCount={rows.length}
        onSearch={setSearch}
        onStatus={setStatus}
        onSort={setSort}
        onView={setView}
        inputRef={(node) => {
          searchRef.current = node;
        }}
      />

      {loading && directory.rows.length === 0 ? (
        <LoadingState />
      ) : rows.length === 0 ? (
        <EmptyDirectory
          hasRows={directory.rows.length > 0}
          total={directory.rows.length}
          onClear={clearFilters}
          onRetry={() => void refetch()}
        />
      ) : view === 'grid' ? (
        <IntegrationGrid rows={rows} results={actions.results} busyId={actions.busyId} onAction={handleAction} />
      ) : (
        <IntegrationList rows={rows} results={actions.results} busyId={actions.busyId} onAction={handleAction} />
      )}
    </div>
  );
}

/**
 * The empty state, which says *which* empty it is.
 *
 * "Nothing at all came back" and "your filters match nothing" are different
 * problems, and the first one is a server problem the user should retry — so the
 * two do not share a message.
 */
function EmptyDirectory({
  hasRows,
  total,
  onClear,
  onRetry,
}: {
  hasRows: boolean;
  total: number;
  onClear: () => void;
  onRetry: () => void;
}) {
  if (!hasRows) {
    return (
      <ErrorState
        title="No integrations to show"
        message="Nothing answered: the cloud catalogue, the runtimes, the mail accounts, the calendars and the channels all came back empty. Re-read them, or check that the server is running."
        onRetry={onRetry}
      />
    );
  }
  return (
    <div className="rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-14 text-center">
      <div className="text-[15px] font-semibold">Nothing matches these filters</div>
      <p className="mt-1 text-xs text-[var(--text-2)]">
        Try another category or clear the search — the directory holds {total} rows.
      </p>
      <button
        type="button"
        onClick={onClear}
        className="mt-4 inline-flex h-8 cursor-pointer items-center rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)]"
      >
        Clear filters
      </button>
    </div>
  );
}
