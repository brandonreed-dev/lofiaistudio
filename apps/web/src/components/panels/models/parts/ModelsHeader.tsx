import { RefreshCw } from 'lucide-react';
import type { Model } from '@lofiaistudio/shared';
import { SubTab } from '@/components/ui/field';
import { useDownloads } from '@/lib/queries/downloads';
import { isActiveDownload } from '../modelPanelHelpers';
import { useModelsRuntime } from '../hooks/useModelsRuntime';
import type { ModelsPanelTab } from '../types';

interface ModelsHeaderProps {
  tab: ModelsPanelTab;
  onTab: (tab: ModelsPanelTab) => void;
  /** Every model the panel can see, for the Installed count. */
  allModels: Model[];
}

/**
 * The panel's top bar: title, the runtime pill, the reconnect button and the tab
 * strip with live counts.
 *
 * The pill reports how many of the registered runtimes are connected, from the
 * same `/api/runtimes` cache the Servers page reads, and the button says
 * "Reconnect" because `POST /api/runtimes/connect` re-probes the configured
 * runtimes — it does not launch a server process.
 */
export function ModelsHeader({ tab, onTab, allModels }: ModelsHeaderProps) {
  const { data: downloads = [] } = useDownloads();
  const runtime = useModelsRuntime();
  const activeDownloads = downloads.filter(isActiveDownload).length;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Models</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Every model your runtimes advertise, what is on disk, and what is downloading.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-xs font-semibold text-[var(--text-1)]"
            title="Runtime status from /api/runtimes"
          >
            <span
              className={`h-[7px] w-[7px] rounded-full ${runtime.connected > 0 ? 'bg-green-500' : 'bg-[var(--red)]'}`}
            />
            {runtime.label}
          </span>
          {runtime.total > 0 && runtime.connected < runtime.total && (
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              disabled={runtime.reconnecting}
              onClick={runtime.reconnect}
              title="Re-probes the runtimes registered in Servers. It does not launch a server process."
            >
              <RefreshCw size={14} className={runtime.reconnecting ? 'animate-spin' : undefined} />
              {runtime.reconnecting ? 'Reconnecting…' : 'Reconnect runtimes'}
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 flex gap-0.5 border-b border-[var(--border-c)]">
        <SubTab active={tab === 'installed'} onClick={() => onTab('installed')}>
          Installed{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {allModels.length}
          </span>
        </SubTab>
        <SubTab active={tab === 'catalog'} onClick={() => onTab('catalog')}>
          Catalog
        </SubTab>
        <SubTab active={tab === 'downloads'} onClick={() => onTab('downloads')}>
          Downloads{' '}
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
            {activeDownloads}
          </span>
        </SubTab>
      </div>
    </>
  );
}
