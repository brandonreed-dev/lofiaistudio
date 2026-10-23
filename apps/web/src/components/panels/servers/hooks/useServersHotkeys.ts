import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';
import type { ServersTab } from '../types';

const TAB_KEYS: Record<string, ServersTab> = { '1': 'runtimes', '2': 'dependencies', '3': 'activity' };

/**
 * The panel's keyboard shortcuts.
 *
 * | Key | Action |
 * | --- | --- |
 * | `/` | focus the filter search |
 * | `r` | reconnect every runtime |
 * | `1`–`3` | Runtimes · Dependencies · Activity |
 * | `Esc` | close the lightbox, else the discovery dialog |
 *
 * Escape is checked **before** the editable-target guard, so it still closes the lightbox
 * from the search box or a Configure field — the rule the Calendar and Activity panels use.
 * `/` and the digits are skipped while a field has focus.
 */
export function useServersHotkeys(options: {
  onFocusSearch: () => void;
  onReconnect: () => void;
  onTab: (tab: ServersTab) => void;
  onEscape: () => void;
}): void {
  const { onFocusSearch, onReconnect, onTab, onEscape } = options;

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      if (event.key === '/') {
        event.preventDefault();
        onFocusSearch();
        return;
      }
      if (event.key === 'r') {
        onReconnect();
        return;
      }
      const tab = TAB_KEYS[event.key];
      if (tab) onTab(tab);
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onFocusSearch, onReconnect, onTab, onEscape]);
}
