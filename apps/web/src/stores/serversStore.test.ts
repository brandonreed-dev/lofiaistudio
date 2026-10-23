import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from './shared';
import { installMemoryStorage } from './shared/testStorage';

installMemoryStorage();

/**
 * The Servers panel's view store.
 *
 * Two properties carry it: the persisted view survives a reload, and a *stale or unknown*
 * stored value falls back to a default — a tab nothing renders would leave the panel blank
 * on load, which is exactly how a persisted view store goes wrong.
 */
/**
 * A freshly evaluated store module, so each test's `localStorage` is the one it seeds.
 *
 * The view is read once at module scope (`const initial = readPersistedView()`), so a
 * cached module would keep the first test's view for all of them — `resetModules` is what
 * makes the fallback test meaningful.
 */
async function loadStore() {
  vi.resetModules();
  const { useServersStore, DEFAULT_SERVER_FILTERS } = await import('./serversStore');
  return { useServersStore, DEFAULT_SERVER_FILTERS };
}

describe('serversStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts on the Runtimes tab with no filters', async () => {
    const { useServersStore, DEFAULT_SERVER_FILTERS } = await loadStore();

    expect(useServersStore.getState().tab).toBe('runtimes');
    expect(useServersStore.getState().filters).toEqual(DEFAULT_SERVER_FILTERS);
    expect(useServersStore.getState().openService).toBeNull();
  });

  it('persists the tab and the filters, and not the open lightbox', async () => {
    const { useServersStore } = await loadStore();

    useServersStore.getState().setTab('activity');
    useServersStore.getState().setFilters({ status: 'offline', search: 'oll' });
    useServersStore.getState().setOpenService('ollama');

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.servers.view)!) as Record<string, unknown>;
    expect(stored).toEqual({ tab: 'activity', filters: { status: 'offline', kind: 'all', search: 'oll' } });
    // A lightbox is not view state: reopening the panel must not reopen a dialog.
    expect(stored).not.toHaveProperty('openService');
  });

  it('merges a filter patch rather than replacing the object', async () => {
    const { useServersStore } = await loadStore();

    useServersStore.getState().setFilters({ status: 'online' });
    useServersStore.getState().setFilters({ kind: 'external' });

    expect(useServersStore.getState().filters).toMatchObject({ status: 'online', kind: 'external' });
  });

  it('resets every filter at once', async () => {
    const { useServersStore, DEFAULT_SERVER_FILTERS } = await loadStore();

    useServersStore.getState().setFilters({ status: 'attention', kind: 'built-in', search: 'x' });
    useServersStore.getState().resetFilters();

    expect(useServersStore.getState().filters).toEqual(DEFAULT_SERVER_FILTERS);
  });

  it('falls back when the stored view is a value nothing renders', async () => {
    // A tab from a future version, and a status filter that no longer exists.
    localStorage.setItem(
      STORAGE_KEYS.servers.view,
      JSON.stringify({ tab: 'incidents', filters: { status: 'borked', kind: 'external', search: 42 } }),
    );

    const { useServersStore, DEFAULT_SERVER_FILTERS } = await loadStore();

    expect(useServersStore.getState().tab).toBe('runtimes');
    expect(useServersStore.getState().filters).toEqual({ ...DEFAULT_SERVER_FILTERS, kind: 'external' });
  });
});
