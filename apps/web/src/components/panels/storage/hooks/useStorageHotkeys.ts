import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface StorageHotkeyHandlers {
  /** `/` — focus the search box. */
  onFocusSearch: () => void;
  /** Escape — clear the bulk selection, else close the detail rail. */
  onEscape: () => void;
}

/**
 * The Storage panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Escape is checked before the editable-target guard so it still closes the rail
 * from the search box; `/` is skipped while a field has focus, because typing a
 * slash into a search box must insert a slash.
 *
 * The panel deliberately has no shortcut for delete: an irreversible action behind
 * one keystroke on a selection is a footgun, and the bulk toolbar and the ⋯ menu are
 * both reachable without one.
 */
export function useStorageHotkeys({ onFocusSearch, onEscape }: StorageHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        onFocusSearch();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch]);
}
