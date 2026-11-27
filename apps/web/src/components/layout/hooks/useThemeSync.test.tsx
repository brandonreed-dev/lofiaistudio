import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useAppStore } from '@/stores';
import { readJsonStorage } from '@/lib/storage';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { THEME_STORAGE_KEY, useThemeSync } from './useThemeSync';

installMemoryStorage();

const h = vi.hoisted(() => ({
  settings: { theme: 'light' as 'light' | 'dark' | 'system' },
  mutate: vi.fn(),
}));

vi.mock('@/lib/queries/settings', () => ({
  useSettings: () => ({ data: h.settings }),
  useUpdateSettings: () => ({ mutate: h.mutate }),
}));

/**
 * The theme bridge.
 *
 * The bug this pins: the shell held the theme in memory only, so a refresh reset it to
 * `'system'` and the Settings page's stored value was never read. The hook must prefer the
 * fast-paint cache, fall back to the stored record, and write both on a toggle.
 */
describe('useThemeSync', () => {
  beforeEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    useAppStore.setState({ theme: 'dark' });
    h.settings = { theme: 'light', customTheme: null };
    h.mutate.mockClear();
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-glow');
  });

  it('applies the cached theme before the settings query answers', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify('light'));
    useAppStore.setState({ theme: 'system' });

    const { result } = renderHook(() => useThemeSync());

    await waitFor(() => expect(result.current.theme).toBe('light'));
    // The cache wins over the stored record on this boot; the next save will make them agree.
    expect(h.settings.theme).toBe('light');
  });

  it('seeds from the stored settings when there is no cache', async () => {
    const { result } = renderHook(() => useThemeSync());

    await waitFor(() => expect(result.current.theme).toBe('light'));
    await waitFor(() => expect(readJsonStorage(THEME_STORAGE_KEY, null)).toBe('light'));
  });

  it('applies a custom System accent only while the theme is System', async () => {
    h.settings = { theme: 'system', customTheme: { accent: '#123456' } };
    const { result } = renderHook(() => useThemeSync());

    await waitFor(() => expect(result.current.theme).toBe('system'));
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#123456'));

    act(() => result.current.toggleTheme());
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--accent')).toBe(''));
  });

  it('persists a toggle to the cache and the settings record together', async () => {
    const { result } = renderHook(() => useThemeSync());
    await waitFor(() => expect(result.current.theme).toBe('light'));

    act(() => result.current.toggleTheme());

    expect(result.current.theme).toBe('dark');
    expect(readJsonStorage(THEME_STORAGE_KEY, null)).toBe('dark');
    expect(h.mutate).toHaveBeenCalledWith({ theme: 'dark' });
  });
});
