import { useEffect } from 'react';
import type { DashboardRange } from '@lofiaistudio/shared';
import { useDashboardStore } from '@/stores/dashboardStore';

const RANGE_KEYS: Record<string, DashboardRange> = {
  '1': 'today',
  '2': '7d',
  '3': '30d',
  '4': '90d',
};

const EDITABLE = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * Dashboard hotkeys: `r` refresh · `1`–`4` ranges · `Esc` close the details drawer.
 *
 * Escape is checked before the editable-target guard so it still closes the
 * drawer from a field, which is the same order the Calendar uses.
 */
export function useDashboardHotkeys({ onRefresh, onEscape }: { onRefresh: () => void; onEscape: () => void }) {
  const setRange = useDashboardStore((state) => state.setRange);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      if (event.key === 'Escape') {
        onEscape();
        return;
      }

      const target = event.target as HTMLElement | null;
      if (target && (EDITABLE.has(target.tagName) || target.isContentEditable)) return;

      const range = RANGE_KEYS[event.key];
      if (range) {
        event.preventDefault();
        setRange(range);
        return;
      }

      if (event.key === 'r') {
        event.preventDefault();
        onRefresh();
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onRefresh, onEscape, setRange]);
}
