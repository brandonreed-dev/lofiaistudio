import { useEffect } from 'react';
import { isEditableTarget } from '@/lib/keyboard';
import type { ActivityRange } from '../types';

const RANGE_KEYS: Record<string, ActivityRange> = {
  '1': '1h',
  '2': '24h',
  '3': '7d',
  '4': '30d',
};

/**
 * Activity hotkeys: `/` search · `j`/`k` next/previous · `l` live · `1`–`4`
 * range · `Esc` close.
 *
 * Escape runs before the editable-target guard so it still closes the drawer
 * from the search box (Calendar/Dashboard precedent); `/` is skipped while a
 * field has focus, because typing a slash must insert a slash.
 */
export function useActivityHotkeys({
  onFocusSearch,
  onNext,
  onPrevious,
  onEscape,
  onToggleLive,
  onRange,
}: {
  onFocusSearch: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onEscape: () => void;
  onToggleLive: () => void;
  onRange: (range: ActivityRange) => void;
}): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
        return;
      }
      if (event.defaultPrevented) return;
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        onFocusSearch();
        return;
      }
      if (event.key === 'j') {
        onNext();
        return;
      }
      if (event.key === 'k') {
        onPrevious();
        return;
      }
      if (event.key === 'l') {
        onToggleLive();
        return;
      }
      const range = RANGE_KEYS[event.key];
      if (range) {
        event.preventDefault();
        onRange(range);
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onEscape, onFocusSearch, onNext, onPrevious, onRange, onToggleLive]);
}
