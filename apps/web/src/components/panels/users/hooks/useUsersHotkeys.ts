import { useEffect, type RefObject } from 'react';
import { isEditableTarget } from '@/lib/keyboard';

/**
 * The panel's keyboard shortcuts.
 *
 * `/` focuses the search box, `n` opens the invite dialog, and Escape closes the
 * editor — checked *before* the editable-target guard so it still works from a
 * field, the rule the other panels' hotkey hooks follow.
 */
export function useUsersHotkeys({
  searchRef,
  onNewInvite,
  onEscape,
}: {
  searchRef: RefObject<HTMLInputElement | null>;
  onNewInvite: () => void;
  onEscape: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (isEditableTarget(event.target)) return;
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === 'n' && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        onNewInvite();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onNewInvite, onEscape, searchRef]);
}
