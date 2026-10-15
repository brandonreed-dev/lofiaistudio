import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from './shared/testStorage';

installMemoryStorage();

import { useProjectsStore } from './projectsStore';

describe('projectsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useProjectsStore.setState({
      view: 'grid',
      statusFilter: 'all',
      envFilter: 'all',
      query: '',
      selectedIds: [],
    });
  });

  it('persists the gallery layout under its own key', () => {
    useProjectsStore.getState().setView('list');

    expect(JSON.parse(localStorage.getItem('localai-projects-view')!)).toEqual({ view: 'list' });
  });

  it('keeps the filters out of storage', () => {
    useProjectsStore.getState().setStatusFilter('archived');
    useProjectsStore.getState().setEnvFilter('production');

    expect(useProjectsStore.getState().statusFilter).toBe('archived');
    expect(useProjectsStore.getState().envFilter).toBe('production');
    // Nothing was written: only the layout is persisted.
    expect(localStorage.getItem('localai-projects-view')).toBeNull();
  });

  it('toggles a project into and out of the selection', () => {
    useProjectsStore.getState().toggleSelected('p1');
    useProjectsStore.getState().toggleSelected('p2');
    expect(useProjectsStore.getState().selectedIds).toEqual(['p1', 'p2']);

    useProjectsStore.getState().toggleSelected('p1');
    expect(useProjectsStore.getState().selectedIds).toEqual(['p2']);
  });

  it('clears the selection', () => {
    useProjectsStore.getState().setSelected(['p1', 'p2']);
    useProjectsStore.getState().clearSelected();
    expect(useProjectsStore.getState().selectedIds).toEqual([]);
  });

  it('loads a previously persisted layout at store-creation time', async () => {
    localStorage.setItem('localai-projects-view', JSON.stringify({ view: 'list' }));
    vi.resetModules();

    const fresh = await import('./projectsStore');
    expect(fresh.useProjectsStore.getState().view).toBe('list');
  });

  it('falls back to grid for a corrupt or unknown persisted layout', async () => {
    localStorage.setItem('localai-projects-view', JSON.stringify({ view: 'carousel' }));
    vi.resetModules();

    const fresh = await import('./projectsStore');
    expect(fresh.useProjectsStore.getState().view).toBe('grid');
  });
});
