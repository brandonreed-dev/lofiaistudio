import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

export interface SkillHotkeyHandlers {
  /** `/` — focus the list's search box. */
  onFocusSearch: () => void;
  /** `n` — open the create lightbox. */
  onNewSkill: () => void;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The Skills panel's keyboard shortcuts, in one place so the root stays a thin orchestrator.
 *
 * Escape is checked before the editable-target guard so it still closes the editor from the
 * search box; `/` and `n` are skipped while a field has focus, because typing a slash into a
 * search box must insert a slash.
 *
 * There is deliberately **no "run the selected skill" shortcut**: the old panel bound
 * Ctrl+Enter to "run the first enabled skill in the visible list", which fired a network call at
 * whichever row happened to sort first. Running a skill is the Test tab's button, where the
 * inputs and the target are both visible.
 */
export function useSkillsHotkeys({ onFocusSearch, onNewSkill, onEscape }: SkillHotkeyHandlers): void {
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
        onNewSkill();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNewSkill]);
}
