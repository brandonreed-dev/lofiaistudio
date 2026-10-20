import { useCallback } from 'react';
import { useCodeStore } from '@/stores/codeStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { useAppDialog } from '@/components/ui/dialog';

/**
 * The panel's write surface: save, save all, close, delete.
 *
 * One place, called once by the panel root, because the toolbar, the tab strip and the
 * explorer all reach for the same actions — and because the two destructive ones
 * (closing a modified buffer, deleting a file) both have to ask first. Closing used to
 * discard unsaved edits silently, which is the one thing a tab strip must never do.
 */
export interface CodeBufferActions {
  saveActive: () => Promise<void>;
  saveAll: () => Promise<void>;
  requestClose: (id: string) => Promise<void>;
  requestDelete: (path: string, name: string) => Promise<void>;
}

type Dialog = ReturnType<typeof useAppDialog>;

export function useCodeBuffers(dialog: Dialog): CodeBufferActions {
  const pushToast = useOrchestrationStore((s) => s.pushToast);

  const saveActive = useCallback(async () => {
    const state = useCodeStore.getState();
    const active = state.buffers.find((b) => b.id === state.activeBufferId);
    if (!active || !active.modified) return;
    await state.saveBuffer(active.id);
    const after = useCodeStore.getState();
    if (after.lastError) pushToast(after.lastError);
    else pushToast(`Saved ${active.name}`);
  }, [pushToast]);

  const saveAll = useCallback(async () => {
    const dirty = useCodeStore.getState().buffers.filter((b) => b.modified);
    if (dirty.length === 0) {
      pushToast('Nothing to save');
      return;
    }
    await useCodeStore.getState().saveAll();
    const after = useCodeStore.getState();
    if (after.lastError) pushToast(after.lastError);
    else pushToast(`Saved ${dirty.length} file${dirty.length === 1 ? '' : 's'}`);
  }, [pushToast]);

  const requestClose = useCallback(
    async (id: string) => {
      const buffer = useCodeStore.getState().buffers.find((b) => b.id === id);
      if (!buffer) return;
      if (buffer.modified) {
        const confirmed = await dialog.confirm({
          title: 'Discard unsaved changes?',
          message: `"${buffer.name}" has unsaved changes. Closing the tab discards them.`,
          confirmLabel: 'Discard',
          danger: true,
        });
        if (!confirmed) return;
      }
      useCodeStore.getState().closeBuffer(id);
    },
    [dialog],
  );

  const requestDelete = useCallback(
    async (path: string, name: string) => {
      const confirmed = await dialog.confirm({
        title: 'Delete file',
        message: `Delete "${name}" from the workspace? This cannot be undone.`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      await useCodeStore.getState().deleteFile(path);
      const after = useCodeStore.getState();
      if (after.lastError) pushToast(after.lastError);
      else pushToast(`Deleted ${name}`);
    },
    [dialog, pushToast],
  );

  return { saveActive, saveAll, requestClose, requestDelete };
}
