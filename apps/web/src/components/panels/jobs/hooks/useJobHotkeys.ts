import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface JobHotkeyHandlers {
  /** `/` — focus the History search box. */
  onFocusSearch: () => void;
  /** `n` — open the editor on a new job. */
  onNewJob: () => void;
  /** Escape — close the run drawer, else the editor. */
  onEscape: () => void;
}

/**
 * The Jobs panel's keyboard shortcuts, in one place so the root stays a thin orchestrator.
 *
 * Escape is checked *before* the editable-target guard so it still closes the drawer from a
 * text field inside it — the rule `useCalendarHotkeys` and `useTaskHotkeys` follow.
 */
export function useJobHotkeys({ onFocusSearch, onNewJob, onEscape }: JobHotkeyHandlers): void {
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
      if (event.key === 'n') {
        event.preventDefault();
        onNewJob();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNewJob]);
}
