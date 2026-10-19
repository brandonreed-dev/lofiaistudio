import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface ModelsHotkeyHandlers {
  /** `/` — focus the installed-list search box. */
  onFocusSearch: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Models panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Escape is checked before the editable-target guard so it still closes the
 * details drawer from the search box; `/` follows the Inbox/Audio precedent and
 * is skipped while a field has focus, because typing a slash into a search box
 * must insert a slash.
 */
export function useModelsHotkeys({ onFocusSearch, onEscape }: ModelsHotkeyHandlers): void {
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
