import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';
import type { CalendarView } from '../types';

export interface CalendarHotkeyHandlers {
  /** `/` — focus the quick-add box. */
  onFocusQuickAdd: () => void;
  /** `t` — jump back to today. */
  onToday: () => void;
  /** `n` — open the new-event modal. */
  onNewEvent: () => void;
  /** `d`/`w`/`m`/`a` — switch view. */
  onView: (view: CalendarView) => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

const VIEW_KEYS: Record<string, CalendarView> = { d: 'day', w: 'week', m: 'month', a: 'agenda' };

/**
 * The Calendar panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator. Escape is handled even while a text field has focus (it closes
 * the modal), which is why it is checked before the editable-target guard.
 */
export function useCalendarHotkeys({
  onFocusQuickAdd,
  onToday,
  onNewEvent,
  onView,
  onEscape,
}: CalendarHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        onFocusQuickAdd();
        return;
      }
      if (event.key === 't') {
        event.preventDefault();
        onToday();
        return;
      }
      if (event.key === 'n') {
        event.preventDefault();
        onNewEvent();
        return;
      }
      const view = VIEW_KEYS[event.key];
      if (view) {
        event.preventDefault();
        onView(view);
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusQuickAdd, onNewEvent, onToday, onView]);
}
