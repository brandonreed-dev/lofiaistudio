import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { RUNTIME_SERVICES, type RuntimeEvent } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { pathForView } from '@/routes/routePaths';
import { formatLatency } from '../../serversHelpers';
import { ModalityChips, ProcessStateChip, ServerStatusChip, ServiceAvatar } from '../shared/ServerBadges';
import { btnPrimary, btnSecondary } from '../shared/buttons';
import { ServerConfigureTab } from './ServerConfigureTab';
import { ServerLogsTab } from './ServerLogsTab';
import type { ServerLightboxTab, ServerRow } from '../../types';
import type { useServerActions } from '../../hooks/useServerActions';
import type { useServerDraft } from '../../hooks/useServerDraft';
import type { useRuntimeLogs } from '../../hooks/useRuntimeLogs';

const TABS: { id: ServerLightboxTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'models', label: 'Models' },
  { id: 'logs', label: 'Logs' },
  { id: 'configure', label: 'Configure' },
];

/**
 * One service, in detail.
 *
 * The mock's four tabs, with one of them replaced: **Models** is a read-only list plus
 * *Open in Models*, because load/unload semantics differ per runtime and the Models panel
 * already owns the one surface that can act on them (`docs/models.md`). Logs appears only for
 * a service Studio can supervise — there is no output to capture otherwise — and Configure
 * only where there are fields to edit.
 */
export function ServerLightbox({
  row,
  tab,
  events,
  supervisionEnabled,
  actions,
  draftApi,
  logs,
  onTab,
  onClose,
}: {
  row: ServerRow;
  tab: ServerLightboxTab;
  events: RuntimeEvent[];
  supervisionEnabled: boolean;
  actions: ReturnType<typeof useServerActions>;
  draftApi: ReturnType<typeof useServerDraft>;
  logs: ReturnType<typeof useRuntimeLogs>;
  onTab: (tab: ServerLightboxTab) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const busy = actions.busyService === row.service;
  const running =
    row.process?.state === 'running' || row.process?.state === 'starting' || row.process?.state === 'restarting';

  // The lightbox owns Escape as well as the panel's hotkey, so it closes from a field the
  // hotkey deliberately ignores.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const tabs = TABS.filter((entry) => {
    if (entry.id === 'logs') return row.capabilities.supervised;
    if (entry.id === 'configure') return row.capabilities.configurable;
    return true;
  });

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`${row.label} details`}
    >
      <div className="flex h-[min(720px,92vh)] w-[min(1000px,96vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[0_30px_80px_rgba(0,0,0,0.4)]">
        <div className="flex items-center gap-3 border-b border-[var(--border-c)] px-5 py-3.5">
          <ServiceAvatar service={row.service} size={36} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {/* The dialog's own heading, so the panel's h1 → h2 → h3 section order holds. */}
              <h2 className="truncate text-[15.5px] font-semibold">{row.label}</h2>
              <ServerStatusChip status={row.status} />
              {row.capabilities.supervised && row.process && <ProcessStateChip state={row.process.state} />}
            </div>
            <div className="truncate text-[12px] text-[var(--text-2)]">
              {row.endpoint || (row.capabilities.configurable ? 'No endpoint configured' : 'Built in to the Studio')}
            </div>
          </div>
          <button type="button" className={btnSecondary} onClick={() => navigate(pathForView('models'))}>
            Open in Models
          </button>
          <button type="button" aria-label="Close" className={btnSecondary} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[var(--border-c)] px-4">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => onTab(entry.id)}
              className={cn(
                'cursor-pointer border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors',
                tab === entry.id
                  ? 'border-[var(--accent)] text-[var(--text-0)]'
                  : 'border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]',
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-5">
          {tab === 'overview' && (
            <ServerOverviewTab row={row} events={events} actions={actions} busy={busy} running={running} />
          )}
          {tab === 'models' && <ServerModelsTab row={row} />}
          {tab === 'logs' && <ServerLogsTab logs={logs} serviceLabel={row.label} />}
          {tab === 'configure' && (
            <ServerConfigureTab row={row} draftApi={draftApi} supervisionEnabled={supervisionEnabled} />
          )}
        </div>
      </div>
    </div>
  );
}

/** The measured figures, the real facts, and what the service may be asked to do. */
function ServerOverviewTab({
  row,
  events,
  actions,
  busy,
  running,
}: {
  row: ServerRow;
  events: RuntimeEvent[];
  actions: ReturnType<typeof useServerActions>;
  busy: boolean;
  running: boolean;
}) {
  const definition = RUNTIME_SERVICES[row.service];
  const figures = [
    { label: 'Models', value: row.models.length === 0 ? '—' : `${row.loadedCount} of ${row.models.length}` },
    { label: 'Avg latency', value: formatLatency(row.avgLatencyMs) },
    { label: 'Requests · 7d', value: String(row.requests) },
    { label: 'Restarts', value: row.process ? String(row.process.restarts) : '—' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-4 gap-3 max-[800px]:grid-cols-2">
        {figures.map((figure) => (
          <div key={figure.label} className="rounded-xl border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
            <div className="text-[11.5px] text-[var(--text-2)]">{figure.label}</div>
            <div className="text-[17px] font-bold">{figure.value}</div>
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
        <dt className="text-[var(--text-2)]">Adapters</dt>
        <dd>{row.adapters.join(', ')}</dd>
        <dt className="text-[var(--text-2)]">Modalities</dt>
        <dd className="flex flex-wrap gap-1.5">
          {row.modalities.length === 0 ? (
            <span className="text-[var(--text-3)]">None reported</span>
          ) : (
            <ModalityChips modalities={row.modalities} />
          )}
        </dd>
        <dt className="text-[var(--text-2)]">Version</dt>
        <dd>{row.version ? `v${row.version}` : '—'}</dd>
        <dt className="text-[var(--text-2)]">Kind</dt>
        <dd>{definition.kind === 'built-in' ? 'Built in to the Studio' : 'External process'}</dd>
        <dt className="text-[var(--text-2)]">Launch command</dt>
        <dd className="break-all font-mono text-[12px]">{row.process?.command ?? (definition.commandHint || '—')}</dd>
        <dt className="text-[var(--text-2)]">Process id</dt>
        <dd>{row.process?.pid ?? '—'}</dd>
        <dt className="text-[var(--text-2)]">Last error</dt>
        <dd className={row.process?.lastError ? 'text-[var(--red)]' : undefined}>{row.process?.lastError ?? '—'}</dd>
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        {row.capabilities.supervised && !running && (
          <button
            type="button"
            className={btnPrimary}
            onClick={() => actions.startService(row.service)}
            disabled={busy}
          >
            Start
          </button>
        )}
        {row.capabilities.supervised && running && (
          <>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => actions.stopService(row.service)}
              disabled={busy}
            >
              Stop
            </button>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => actions.restartService(row.service)}
              disabled={busy}
            >
              Restart
            </button>
          </>
        )}
        {row.capabilities.probeable && row.endpoint.trim() !== '' && (
          <button
            type="button"
            className={btnSecondary}
            onClick={() => void actions.testService(row.service, row.endpoint)}
            disabled={busy}
          >
            Test connection
          </button>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-[13px] font-semibold">Recent transitions</h3>
        {events.length === 0 ? (
          <p className="text-[12.5px] text-[var(--text-3)]">Nothing recorded for this service yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {events.slice(0, 5).map((event) => (
              <li key={event.id} className="flex items-center gap-2 text-[12.5px]">
                <span className="font-semibold">{event.type}</span>
                <span className="min-w-0 truncate text-[var(--text-2)]">{event.detail ?? ''}</span>
                <span className="flex-1" />
                <span className="shrink-0 text-[var(--text-3)]">{relativeTime(event.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** What the service reported, read-only — the Models panel owns load and unload. */
function ServerModelsTab({ row }: { row: ServerRow }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] text-[var(--text-2)]">
        Read-only: loading and unloading a model means something different per runtime, so the Models panel owns that
        action.
      </p>
      {row.models.length === 0 ? (
        <p className="text-[13px] text-[var(--text-3)]">
          This service reported no models{row.status === 'online' ? '' : ' — it is not online'}.
        </p>
      ) : (
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.05em] text-[var(--text-3)]">
              <th scope="col" className="py-1.5">
                Model
              </th>
              <th scope="col" className="py-1.5">
                Modality
              </th>
              <th scope="col" className="py-1.5">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {row.models.map((model) => (
              <tr key={`${model.runtime}:${model.id}`} className="border-t border-[var(--border-c)]">
                <td className="py-1.5">
                  <div className="font-medium">{model.name}</div>
                  <div className="text-[11.5px] text-[var(--text-3)]">{model.id}</div>
                </td>
                <td className="py-1.5 text-[var(--text-2)]">{model.modality}</td>
                <td className="py-1.5 text-[var(--text-2)]">{model.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
