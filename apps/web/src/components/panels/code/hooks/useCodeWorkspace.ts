import { useEffect } from 'react';
import { getOpenBufferPaths, useCodeStore } from '@/stores/codeStore';
import { findEntry } from '../codeTreeHelpers';

/**
 * Loads the workspace and restores the buffers a previous session left open.
 *
 * The restore runs once the tree has arrived, which is what lets it skip a path that
 * no longer exists: re-opening it would fetch a 404 and leave an error the user never
 * caused. A truncated tree is the exception — a file can be real without being listed —
 * so then every remembered path is attempted.
 */
export function useCodeWorkspace(): { reload: () => void } {
  const connected = useCodeStore((s) => s.connected);
  const loadWorkspace = useCodeStore((s) => s.loadWorkspace);
  const openFile = useCodeStore((s) => s.openFile);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (!connected) return;
    const { buffers, tree, treeTruncated } = useCodeStore.getState();
    const open = new Set(buffers.map((b) => b.path));
    for (const path of getOpenBufferPaths()) {
      if (open.has(path)) continue;
      if (!treeTruncated && !findEntry(tree, path)) continue;
      void openFile(path);
    }
  }, [connected, openFile]);

  return { reload: () => void loadWorkspace() };
}
