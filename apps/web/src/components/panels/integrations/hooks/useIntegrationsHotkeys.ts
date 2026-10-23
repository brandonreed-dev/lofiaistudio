import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface IntegrationsHotkeyHandlers {
  /** `/` — focus the directory's search box. */
  onFocusSearch: () => void;
  /** Escape — close the topmost overlay this panel owns (menu, then editor). */
  onEscape: () => void;
}

/**
 * The Integrations panel's keyboard shortcuts, in one place so the root stays a
 * thin orchestrator.
 *
 * Escape is checked before the editable-target guard so it still closes the editor
 * from a credential field; `/` is skipped while a field has focus, because typing
 * a slash into a search box must insert a slash. `Ctrl+S` is owned by the lightbox
 * itself (it must work while typing), not by this hook.
 */
export function useIntegrationsHotkeys({ onFocusSearch, onEscape }: IntegrationsHotkeyHandlers): void {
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
