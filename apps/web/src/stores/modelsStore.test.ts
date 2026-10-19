import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from './shared/testStorage';

installMemoryStorage();

import { useModelsStore } from './modelsStore';
import { STORAGE_KEYS } from './shared';

/**
 * The Models panel's view state: the layout persists (so reopening the panel
 * returns to the view you left) and the filters do not (a stale search that hides
 * every model is a worse greeting than a full list).
 */
describe('modelsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useModelsStore.setState({ search: '', modality: 'all', runtime: 'all', status: 'all', view: 'list' });
  });

  it('starts on the list view with no filters', () => {
    const state = useModelsStore.getState();

    expect(state.view).toBe('list');
    expect(state.search).toBe('');
    expect(state.modality).toBe('all');
    expect(state.runtime).toBe('all');
    expect(state.status).toBe('all');
  });

  it('persists the layout under its own key', () => {
    useModelsStore.getState().setView('grid');

    expect(useModelsStore.getState().view).toBe('grid');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.models.view)!)).toEqual({ view: 'grid' });
  });

  it('does not persist the filters', () => {
    useModelsStore.getState().setSearch('qwen');
    useModelsStore.getState().setModality('audio');
    useModelsStore.getState().setRuntime('ollama');
    useModelsStore.getState().setStatus('loaded');

    // Nothing was written: only the layout is persisted, so a reload starts with a
    // full list rather than a search that hides every model.
    expect(localStorage.getItem(STORAGE_KEYS.models.view)).toBeNull();
    expect(useModelsStore.getState()).toMatchObject({
      search: 'qwen',
      modality: 'audio',
      runtime: 'ollama',
      status: 'loaded',
    });
  });

  it('clears every filter at once', () => {
    useModelsStore.setState({ search: 'qwen', modality: 'audio', runtime: 'ollama', status: 'loaded' });

    useModelsStore.getState().clearFilters();

    expect(useModelsStore.getState()).toMatchObject({
      search: '',
      modality: 'all',
      runtime: 'all',
      status: 'all',
    });
  });

  it('falls back to the list view when the stored value is not a layout', async () => {
    localStorage.setItem(STORAGE_KEYS.models.view, JSON.stringify({ view: 'bogus' }));
    vi.resetModules();
    const fresh = await import('./modelsStore');

    expect(fresh.useModelsStore.getState().view).toBe('list');
  });

  it('loads a persisted grid layout at store-creation time', async () => {
    localStorage.setItem(STORAGE_KEYS.models.view, JSON.stringify({ view: 'grid' }));
    vi.resetModules();
    const fresh = await import('./modelsStore');

    expect(fresh.useModelsStore.getState().view).toBe('grid');
  });
});
