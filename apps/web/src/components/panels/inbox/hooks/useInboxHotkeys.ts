import { useEffect } from 'react';
import type { InboxFolder, InboxMessage } from '@lofiaistudio/shared';
import { FOLDER_META, FOLDER_ORDER, isEditableTarget } from '../inboxHelpers';

export interface InboxHotkeyHandlers {
  /** `c` — start a new message. */
  onCompose: () => void;
  /** `r` — sync every account. */
  onRefresh: () => void;
  /** `j`/`k` — move up and down the visible list. */
  messages: InboxMessage[];
  selectedMessageId: string | null;
  onSelectMessage: (message: InboxMessage) => void;
  /** `1`-`6` — jump to a folder. */
  onFolder: (folder: InboxFolder) => void;
  /** `e` — archive the selected message. */
  onArchiveSelected?: () => void;
  /** `/` — focus the list search. Return the input to focus, if the panel owns one. */
  onFocusSearch?: () => HTMLElement | null;
  /** Escape — close the topmost overlay this panel owns. */
  onEscape: () => void;
}

/**
 * The panel's keyboard shortcuts, in one place so the root is not a keydown
 * switchboard. Escape is handled here only for the overlays the panel root knows
 * about (compose, selection); dialogs handle their own.
 */
export function useInboxHotkeys({
  onCompose,
  onRefresh,
  messages,
  selectedMessageId,
  onSelectMessage,
  onFolder,
  onArchiveSelected,
  onFocusSearch,
  onEscape,
}: InboxHotkeyHandlers): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        const target = onFocusSearch?.();
        if (target) {
          event.preventDefault();
          target.focus();
        }
        return;
      }

      if (event.key === 'c') {
        event.preventDefault();
        onCompose();
        return;
      }

      if (event.key === 'r') {
        event.preventDefault();
        onRefresh();
        return;
      }

      if (event.key >= '1' && event.key <= String(FOLDER_ORDER.length)) {
        const folder = FOLDER_ORDER[Number(event.key) - 1];
        if (folder && FOLDER_META[folder]) {
          event.preventDefault();
          onFolder(folder);
        }
        return;
      }

      if (
        (event.key === 'j' || event.key === 'ArrowDown' || event.key === 'k' || event.key === 'ArrowUp') &&
        messages.length > 0
      ) {
        event.preventDefault();
        const direction = event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1;
        const current = messages.findIndex((message) => message.id === selectedMessageId);
        const nextIndex = current === -1 ? 0 : Math.min(messages.length - 1, Math.max(0, current + direction));
        const next = messages[nextIndex];
        if (next) onSelectMessage(next);
        return;
      }

      if (event.key === 'Escape') {
        onEscape();
        return;
      }

      if (event.key === 'e') {
        event.preventDefault();
        onArchiveSelected?.();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [
    messages,
    onArchiveSelected,
    onCompose,
    onEscape,
    onFocusSearch,
    onFolder,
    onRefresh,
    onSelectMessage,
    selectedMessageId,
  ]);
}
