import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { STORAGE_KEYS } from '@/stores/shared';
import { useSkillsStore } from './skillsStore';

/**
 * The panel's view state.
 *
 * Only two things are persisted (the layout and the tab) and the selection is not, so the tests
 * pin exactly that — plus the rule that switching tabs drops the selection, because a bulk action
 * must never reach a skill that is no longer on screen.
 */

installMemoryStorage();

const reset = () =>
  useSkillsStore.setState({
    view: 'table',
    tab: 'installed',
    search: '',
    category: '',
    execution: '',
    status: 'all',
    starredOnly: false,
    sort: 'name',
    selection: [],
  });

beforeEach(() => {
  localStorage.clear();
  reset();
});

describe('skillsStore', () => {
  it('starts on the installed tab in the table layout', () => {
    expect(useSkillsStore.getState()).toMatchObject({ view: 'table', tab: 'installed', sort: 'name' });
  });

  it('persists the layout and the tab, and nothing else', () => {
    useSkillsStore.getState().setView('grid');
    useSkillsStore.getState().setTab('custom');
    useSkillsStore.getState().setSearch('domain');

    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.skills.view) ?? '{}')).toEqual({
      view: 'grid',
      tab: 'custom',
    });
    // A stale search that hides every skill is a worse greeting than a full list.
    expect(JSON.stringify(JSON.parse(localStorage.getItem(STORAGE_KEYS.skills.view) ?? '{}'))).not.toContain('domain');
  });

  it('reads back what it stored', async () => {
    localStorage.setItem(STORAGE_KEYS.skills.view, JSON.stringify({ view: 'grid', tab: 'categories' }));

    // The store is created at import time, so a fresh module registry is what a reload looks like.
    vi.resetModules();
    const reloaded = await import('./skillsStore');
    expect(reloaded.useSkillsStore.getState()).toMatchObject({ view: 'grid', tab: 'categories' });
  });

  it('ignores a stored value that is not a tab it knows', () => {
    localStorage.setItem(STORAGE_KEYS.skills.view, JSON.stringify({ view: 'nope', tab: 'marketplace' }));
    expect(useSkillsStore.getState()).toMatchObject({ view: 'table', tab: 'installed' });
  });

  it('clears the selection when the tab changes', () => {
    useSkillsStore.getState().toggleSelected('s1');
    expect(useSkillsStore.getState().selection).toEqual(['s1']);

    useSkillsStore.getState().setTab('custom');
    expect(useSkillsStore.getState().selection).toEqual([]);
  });

  it('toggles one skill in and out of the selection', () => {
    useSkillsStore.getState().toggleSelected('s1');
    useSkillsStore.getState().toggleSelected('s2');
    useSkillsStore.getState().toggleSelected('s1');
    expect(useSkillsStore.getState().selection).toEqual(['s2']);
  });

  it('clears every filter at once, and leaves the tab and layout alone', () => {
    useSkillsStore.getState().setView('grid');
    useSkillsStore.getState().setSearch('x');
    useSkillsStore.getState().setCategory('Web');
    useSkillsStore.getState().setExecution('http');
    useSkillsStore.getState().setStatus('failing');
    useSkillsStore.getState().setStarredOnly(true);
    useSkillsStore.getState().setSort('runs');

    useSkillsStore.getState().clearFilters();

    expect(useSkillsStore.getState()).toMatchObject({
      search: '',
      category: '',
      execution: '',
      status: 'all',
      starredOnly: false,
      sort: 'name',
      view: 'grid',
    });
  });
});
