import { useMemo } from 'react';
import type { StorageFileInfo } from '@lofiaistudio/shared';
import { useStorageStore } from '@/stores/storageStore';
import { folderStats, visibleFiles } from '../storageHelpers';
import type { FolderStats } from '../types';

export interface StorageFileView {
  /** The entries the grid and the list render, in order. */
  visible: StorageFileInfo[];
  /** The selected entry, resolved from the listing (never a stale copy). */
  selected: StorageFileInfo | null;
  /** The entries the bulk toolbar acts on. */
  selectedEntries: StorageFileInfo[];
  /** Totals for the whole folder, not just what the filter shows. */
  stats: FolderStats;
  /** True when a filter or a search is narrowing the listing. */
  narrowed: boolean;
}

/**
 * The listing as the panel draws it: filtered, sorted, and joined with the two
 * selections.
 *
 * A pure derivation over the query's `files`, so the pills, the toolbar, the counts
 * and the empty state cannot disagree — they all read this one result. `selected` is
 * resolved from the listing rather than held as a copy, so a delete cannot leave the
 * rail showing a file that no longer exists.
 */
export function useStorageFileView(files: StorageFileInfo[]): StorageFileView {
  const filter = useStorageStore((state) => state.filter);
  const sort = useStorageStore((state) => state.sort);
  const search = useStorageStore((state) => state.search);
  const selectedPath = useStorageStore((state) => state.selectedPath);
  const selectedPaths = useStorageStore((state) => state.selectedPaths);

  const visible = useMemo(() => visibleFiles(files, filter, search, sort), [files, filter, search, sort]);
  const stats = useMemo(() => folderStats(files), [files]);

  const selected = useMemo(
    () => files.find((file) => file.path === selectedPath && file.type === 'file') ?? null,
    [files, selectedPath],
  );

  const selectedEntries = useMemo(
    () => visible.filter((file) => selectedPaths.includes(file.path)),
    [visible, selectedPaths],
  );

  return {
    visible,
    selected,
    selectedEntries,
    stats,
    narrowed: filter !== 'all' || search.trim() !== '',
  };
}
