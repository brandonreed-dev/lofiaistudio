import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface AgentHotkeyHandlers {
  /** `/` — focus the roster search box. */
  onFocusSearch: () => void;
  /** `n` — open the create drawer. */
  onNewAgent: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Agents panel's keyboard shortcuts, in one place so the root stays a thin
 * orchestrator.
 *
 * Escape is checked before the editable-target guard so it still closes the details
 * drawer from the search box; `/` and `n` are skipped while a field has focus, because
 * typing a slash into a search box must insert a slash.
 */
export function useAgentHotkeys({ onFocusSearch, onNewAgent, onEscape }: AgentHotkeyHandlers): void {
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
        onNewAgent();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNewAgent]);
}
