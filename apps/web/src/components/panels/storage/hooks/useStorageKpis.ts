import { useMemo } from 'react';
import { SERVICE_FOR_RUNTIME, type RuntimeType } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useStorageStats } from '@/lib/queries/storage';
import { useSystemResources } from '@/lib/queries/system';
import { useStorageStore } from '@/stores';
import { SOURCE_SERVICE } from '../storageCatalog';
import { formatCount, folderCaption, sourcesCaption, statsBySource } from '../storageHelpers';
import type { FolderStats, StorageKpi } from '../types';

/**
 * The four figures above the listing.
 *
 * Every one is measured, and every one carries a caption saying what it measured:
 *
 * | Figure | Source | Coverage rule |
 * | --- | --- | --- |
 * | Sources | `GET /api/storage/sources` (`exists`) | always; the caption names a directory that is not there |
 * | This folder | the listing the panel is already showing | always; "after the filter" when one is on |
 * | Data drive | `GET /api/system/resources` (`disk`) | `—` when `statfs` cannot answer, never a zero |
 * | Writer runtimes | `GET /api/runtimes` + the source→service table | `—` until the list arrives; the caption names what is offline |
 *
 * The mock's other two cards are deliberately absent: there is no per-source size
 * figure here (the drive is the honest nearest thing, and it is labelled as the
 * whole drive), and nothing in this app has a "vector database" count to report.
 */
export function useStorageKpis(folder: FolderStats, narrowed: boolean, path: string): StorageKpi[] {
  const sources = useStorageStore((state) => state.sources);
  const { data: stats } = useStorageStats();
  const { data: runtimes } = useRuntimes();
  const { data: resources } = useSystemResources();

  return useMemo(() => {
    const present = sources.filter((source) => source.exists).length;
    const byId = statsBySource(stats);
    const active = sources.find((source) => source.exists) ?? sources[0];
    const activeStats = active ? byId[active.id] : undefined;

    // The services that actually write these directories. Studio's own outputs have
    // none (the archiver and the built-in runtimes write them), so they contribute
    // nothing to the denominator rather than counting as "offline".
    const writerServices = new Set(
      Object.values(SOURCE_SERVICE).filter((service): service is NonNullable<typeof service> => service !== null),
    );
    const writers = (runtimes ?? []).filter((status) =>
      writerServices.has(SERVICE_FOR_RUNTIME[status.type as RuntimeType]),
    );
    const onlineWriters = writers.filter((status) => status.connected);
    const offlineWriters = writers.filter((status) => !status.connected).map((status) => status.type);

    const disk = resources?.disk;

    return [
      {
        id: 'sources',
        label: 'Sources',
        value: `${present} / ${sources.length || 0}`,
        caption: sourcesCaption(sources),
        tone: 'green',
      },
      {
        id: 'folder',
        label: 'This folder',
        value: folderCaption(folder),
        caption: narrowed
          ? 'After the filter'
          : activeStats
            ? `Across ${activeStats.label} · ${formatCount(activeStats.files)} files in the source`
            : path || 'Source root',
        tone: 'accent',
      },
      {
        id: 'disk',
        label: 'Data drive',
        value: disk ? `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}` : '—',
        caption: disk ? `The whole drive at ${disk.path} — not just this source` : 'Not reported by this platform',
        tone: 'blue',
      },
      {
        id: 'runtimes',
        label: 'Writer runtimes',
        value: writers.length > 0 ? `${onlineWriters.length} / ${writers.length}` : '—',
        caption:
          writers.length === 0
            ? 'Reading the runtime list…'
            : offlineWriters.length === 0
              ? 'Every runtime that writes these sources is connected'
              : `Offline: ${offlineWriters.join(', ')}`,
        tone: offlineWriters.length === 0 && writers.length > 0 ? 'green' : 'amber',
      },
    ];
  }, [folder, narrowed, path, resources, runtimes, sources, stats]);
}
