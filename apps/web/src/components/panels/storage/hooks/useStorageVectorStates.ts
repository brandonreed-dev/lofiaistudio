import { useMemo } from 'react';
import { useVectorCollections, useVectorFileStates } from '@/lib/queries/vectors';
import type { VectorFileState } from '@lofiaistudio/shared';

export interface StorageVectorStates {
  /** Per-file state for the folder on screen, keyed by relative path. */
  byPath: Map<string, VectorFileState>;
  /** How many collections exist, for the source strip's count. */
  collectionCount: number;
}

/**
 * The vector state of the folder on screen, and how many collections exist.
 *
 * Read for the *current* folder only, because that is the only listing the panel has — and it is
 * what makes a card's "Indexed"/"Stale" chip a real reading rather than a decoration. A folder
 * with nothing indexed contributes an empty map, so no chip is drawn at all.
 */
export function useStorageVectorStates(sourceId: string | null, path: string): StorageVectorStates {
  const states = useVectorFileStates(sourceId, path);
  const collections = useVectorCollections();

  return useMemo(() => {
    const byPath = new Map<string, VectorFileState>();
    for (const state of states.data ?? []) byPath.set(state.relativePath, state);
    return { byPath, collectionCount: (collections.data ?? []).length };
  }, [collections.data, states.data]);
}
