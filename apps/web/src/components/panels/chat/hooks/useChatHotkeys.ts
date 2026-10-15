import { useEffect } from 'react';

export interface ChatHotkeyHandlers {
  /** Cmd/Ctrl+K — toggle the conversation-search overlay. */
  onSearch: () => void;
  /** Escape — close the topmost overlay the panel owns. */
  onEscape: () => void;
}

/**
 * The chat panel's keyboard shortcuts, in one place so the root is not a keydown
 * switchboard. Escape is handled here only for the overlays the panel root knows
 * about (search, params); dialogs handle their own.
 */
export function useChatHotkeys({ onSearch, onEscape }: ChatHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onSearch();
        return;
      }
      if (event.key === 'Escape') {
        onEscape();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onSearch, onEscape]);
}
