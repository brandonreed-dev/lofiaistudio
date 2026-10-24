import { Database, HardDrive } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useStorageStats } from '@/lib/queries/storage';
import { useRuntimes } from '@/lib/queries/runtimes';
import { SERVICE_FOR_RUNTIME } from '@lofiaistudio/shared';
import { useStorageStore } from '@/stores';
import { SOURCE_SERVICE } from '../storageCatalog';
import { formatCount, statsBySource } from '../storageHelpers';
import type { StoragePanelTab } from '../types';

/**
 * The source strip: one tab per browsable directory, plus the vector indices view.
 *
 * Each tab carries a **real** count — the number of files the server found in that
 * source (`GET /api/storage/stats`), not the number in the folder the panel happens
 * to be showing. The mock's per-tab count was of a global fixture list the client
 * does not have; the totals endpoint is what makes the honest version possible.
 *
 * A source whose directory is missing still gets a tab, marked "not written yet", so
 * a runtime that has produced nothing is visible as exactly that rather than
 * vanishing. A source written by an external service also carries that service's
 * live connectivity, from the same `/api/runtimes` cache the Servers panel reads.
 */
export function StorageSourceTabs({
  tab,
  onTabChange,
  vectorCollections,
}: {
  tab: StoragePanelTab;
  onTabChange: (tab: StoragePanelTab) => void;
  vectorCollections?: number;
}) {
  const sources = useStorageStore((state) => state.sources);
  const activeSourceId = useStorageStore((state) => state.activeSourceId);
  const setActiveSource = useStorageStore((state) => state.setActiveSource);
  const { data: stats } = useStorageStats();
  const { data: runtimes = [] } = useRuntimes();
  const byId = statsBySource(stats);

  const onlineFor = (sourceId: string): boolean | undefined => {
    const service = SOURCE_SERVICE[sourceId];
    if (!service) return undefined;
    const match = runtimes.find((status) => SERVICE_FOR_RUNTIME[status.type] === service);
    return match?.connected;
  };

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-1 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 pt-0.5">
      {sources.map((source) => {
        const entry = byId[source.id];
        const online = onlineFor(source.id);
        return (
          <SubTab
            key={source.id}
            active={tab === 'files' && Boolean(activeSourceId) && activeSourceId === source.id}
            onClick={() => {
              setActiveSource(source.id);
              onTabChange('files');
            }}
          >
            <HardDrive size={14} />
            {source.label}
            <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
              {entry ? formatCount(entry.files) : '—'}
            </span>
            {!source.exists && (
              <span className="text-[10.5px] font-semibold text-[var(--amber)]" title={`${source.path} does not exist`}>
                not written yet
              </span>
            )}
            {online === false && (
              <span
                className="text-[10.5px] font-semibold text-[var(--text-3)]"
                title="The runtime that writes this source is offline"
              >
                runtime offline
              </span>
            )}
          </SubTab>
        );
      })}

      <SubTab active={tab === 'vectors'} onClick={() => onTabChange('vectors')}>
        <Database size={14} />
        Vector indices
        {vectorCollections !== undefined && (
          <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[10.5px] font-semibold text-[var(--text-2)]">
            {formatCount(vectorCollections)}
          </span>
        )}
      </SubTab>
    </div>
  );
}
