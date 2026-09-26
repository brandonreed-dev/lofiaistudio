import { useEffect, useState } from 'react';
import { useAppStore } from '@/stores/appStore';

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveIsDark(theme: 'light' | 'dark' | 'system'): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return systemPrefersDark();
}

/**
 * Effective dark-mode flag for the editor, resolved with the same rules
 * `Layout.tsx` uses to toggle the `.dark` class on `<html>`: an explicit theme
 * wins, `system` defers to the OS preference and re-evaluates on change.
 */
export function useIsDark(): boolean {
  const theme = useAppStore((state) => state.theme);
  const [isDark, setIsDark] = useState(() => resolveIsDark(theme));

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      setIsDark(resolveIsDark(theme));
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => setIsDark(resolveIsDark(theme));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  return isDark;
}
