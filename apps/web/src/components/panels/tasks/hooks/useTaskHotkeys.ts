import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface TaskHotkeyHandlers {
  /** `/` — focus the search box. */
  onFocusSearch: () => void;
  /** `c` — open the quick-add input on the first working column. */
  onNewTask: () => void;
  /** Escape — close the open card drawer. */
  onEscape: () => void;
}

/**
 * The Tasks board's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Escape is checked *before* the editable-target guard so it still closes the drawer
 * from a text field inside it (the rule `useCalendarHotkeys` follows).
 */
export function useTaskHotkeys({ onFocusSearch, onNewTask, onEscape }: TaskHotkeyHandlers): void {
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
        return;
      }
      if (event.key === 'c') {
        event.preventDefault();
        onNewTask();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNewTask]);
}
