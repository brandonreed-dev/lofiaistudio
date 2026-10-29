import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface SocialsHotkeyHandlers {
  /** `/` — focus the account search. */
  onFocusSearch: () => void;
  /** `n` — open the connect lightbox. */
  onNewAccount: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Socials panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Escape is handled **before** the editable-target guard, so it closes the lightbox from
 * inside one of its own fields — the Calendar and Servers rule, and the one that makes a
 * dialog's Escape work at all.
 */
export function useSocialsHotkeys({ onFocusSearch, onNewAccount, onEscape }: SocialsHotkeyHandlers): void {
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
        onNewAccount();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNewAccount]);
}
