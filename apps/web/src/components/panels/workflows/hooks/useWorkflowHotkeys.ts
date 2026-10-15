import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface WorkflowHotkeyHandlers {
  /** `Tab` — open the node picker. */
  onAdd: () => void;
  /** `f` — fit the graph in view. */
  onFit: () => void;
  /** `Delete` / `Backspace` — remove the selected node or edge. */
  onDelete: () => void;
  /** Cmd/Ctrl+Enter — save, then execute. */
  onRun: () => void;
  /** Cmd/Ctrl+S — save. */
  onSave: () => void;
  /** Escape — close the topmost overlay this editor owns. */
  onEscape: () => void;
  /** True while the picker owns Escape, so the canvas does not also react. */
  overlayOpen: boolean;
}

/**
 * The editor's keyboard shortcuts, in one place so the canvas is not a keydown
 * switchboard (the same shape as `useInboxHotkeys` / `useChatHotkeys`).
 *
 * Delete/Backspace is skipped while a field has focus — the mock had to guard
 * this too, or backspacing in the node-name input would delete the node.
 */
export function useWorkflowHotkeys({
  onAdd,
  onFit,
  onDelete,
  onRun,
  onSave,
  onEscape,
  overlayOpen,
}: WorkflowHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;

      if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault();
        onSave();
        return;
      }

      if (modifier && event.key === 'Enter') {
        event.preventDefault();
        onRun();
        return;
      }

      if (isEditableTarget(event.target)) return;
      if (event.altKey) return;

      if (event.key === 'Escape') {
        if (overlayOpen) onEscape();
        return;
      }

      if (event.key === 'Tab') {
        event.preventDefault();
        onAdd();
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        onDelete();
        return;
      }

      if (event.key === 'f') {
        onFit();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onAdd, onDelete, onEscape, onFit, onRun, onSave, overlayOpen]);
}
