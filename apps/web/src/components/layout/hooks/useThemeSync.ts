import { useCallback, useEffect, useRef } from 'react';
import { useAppStore } from '@/stores';
import { useSettings, useUpdateSettings } from '@/lib/queries/settings';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

/** Where the last applied theme is cached for an instant first paint. */
export const THEME_STORAGE_KEY = 'localai-theme';

type Theme = 'light' | 'dark' | 'system';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

/** `#rrggbb` → `rgba(r, g, b, alpha)` for the accent's glow. */
function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Keeps the shell's theme in step with the stored settings record.
 *
 * The store used to hold the theme in memory only, so every refresh reset it to `'system'` and
 * the Settings page's saved value was never read. This hook is the one bridge:
 *
 * - the cached value is applied immediately (no light flash before the query answers);
 * - otherwise the stored `settings.theme` seeds the store once;
 * - the header toggle writes the store, the cache and `PUT /api/settings` together, so a reload
 *   and a server restart both land on the same theme.
 */
export function useThemeSync() {
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const { data: settings } = useSettings();
  const updateSettings = useUpdateSettings();
  const hydrated = useRef(false);

  useEffect(() => {
    if (hydrated.current) return;
    const cached = readJsonStorage<Theme | null>(THEME_STORAGE_KEY, null);
    if (isTheme(cached)) {
      setTheme(cached);
      hydrated.current = true;
      return;
    }
    if (isTheme(settings?.theme)) {
      setTheme(settings.theme);
      writeJsonStorage(THEME_STORAGE_KEY, settings.theme);
      hydrated.current = true;
    }
  }, [settings, setTheme]);

  // Any theme change (header, Settings page, import) keeps the fast-paint cache in step — but
  // only after hydration. Writing the store's default before the settings query answers would
  // create a cache that the next boot treats as the user's choice.
  useEffect(() => {
    if (!hydrated.current) return;
    writeJsonStorage(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // A custom System accent is an inline override of the two accent variables; removing it
  // restores the theme's own values. It deliberately applies only while the theme is `system`.
  const customAccent = settings?.customTheme?.accent;
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'system' && customAccent) {
      root.style.setProperty('--accent', customAccent);
      root.style.setProperty('--accent-glow', hexToRgba(customAccent, 0.35));
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-glow');
    }
  }, [customAccent, theme]);

  const toggleTheme = useCallback(() => {
    const effective = theme === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : theme;
    const next: Theme = effective === 'dark' ? 'light' : 'dark';
    setTheme(next);
    writeJsonStorage(THEME_STORAGE_KEY, next);
    // The server is the durable copy; a failed write still leaves the local choice applied.
    updateSettings.mutate({ theme: next });
  }, [setTheme, theme, updateSettings]);

  return { theme, toggleTheme };
}
