import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface SettingsHotkeyHandlers {
  /** `/` — focus the settings search box. */
  onFocusSearch: () => void;
  /** `Ctrl/Cmd+S` — save the draft. */
  onSave: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Settings panel's keyboard shortcuts.
 *
 * Escape and `Ctrl/Cmd+S` are checked **before** the editable-target guard, because both must
 * work while a field has focus: Escape closes the open dialog from inside its textarea, and a
 * save that only worked when the form was unfocused would be useless. `/` is skipped while a
 * field has focus, since typing a slash into a path must insert a slash.
 */
export function useSettingsHotkeys({ onFocusSearch, onSave, onEscape }: SettingsHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        onSave();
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
  }, [onEscape, onFocusSearch, onSave]);
}
