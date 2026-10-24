import { useStorageDirectory as useDirectoryQuery } from '@/lib/queries/storage';
import { useStorageStore } from '@/stores/storageStore';

export interface StorageDirectoryState {
  sourceId: string | null;
  path: string;
  files: import('@lofiaistudio/shared').StorageFileInfo[];
  isLoading: boolean;
  /** The query's own failure (the request did not answer). */
  error: string | null;
  /**
   * The route's `error` field — the source root is missing on disk. A different
   * failure from `error`: the request answered, and the answer is "nothing here".
   */
  directoryMissing: boolean;
  refetch: () => void;
  /** Navigate into a folder. */
  openFolder: (path: string) => void;
  /** Up one level. */
  navigateUp: () => void;
}

/**
 * The panel's directory read, plus navigation.
 *
 * The listing is a keyed query rather than store state, so `(source, path)` *is* the
 * cache key: switching source or folder is a new key, going back is instant, and a
 * delete or an upload refreshes it by invalidation. That is what removed the store's
 * `isLoadingFiles`/`filesError` fields and the manual reload after every write.
 */
export function useStorageDirectory(): StorageDirectoryState {
  const sourceId = useStorageStore((state) => state.activeSourceId);
  const path = useStorageStore((state) => state.currentPath);
  const setPath = useStorageStore((state) => state.setPath);
  const navigateUp = useStorageStore((state) => state.navigateUp);
  const query = useDirectoryQuery(sourceId, path);

  return {
    sourceId,
    path,
    files: query.data?.files ?? [],
    isLoading: query.isLoading,
    error: query.error instanceof Error ? query.error.message : null,
    directoryMissing: Boolean(query.data?.error),
    refetch: () => void query.refetch(),
    openFolder: setPath,
    navigateUp,
  };
}
