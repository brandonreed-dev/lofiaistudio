import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { STORAGE_KEYS } from '@/stores/shared';
import { projectIdForCreate, useProjectScopeStore } from './projectScopeStore';

/**
 * The Studio-wide project scope.
 *
 * One value, and the tests pin the three rules that make it safe: it persists, All projects is the
 * default, and it absorbs the Tasks board's retired key exactly once (so an existing board reopens
 * on the project it was filtered to, and a later change there cannot override the new value).
 */

installMemoryStorage();

const reset = () => useProjectScopeStore.setState({ scopeId: '' });

const persisted = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.projectScope) ?? 'null');

beforeEach(() => {
  localStorage.clear();
  reset();
});

describe('projectScopeStore', () => {
  it('starts on All projects', () => {
    expect(useProjectScopeStore.getState().scopeId).toBe('');
  });

  it('persists the chosen project', () => {
    useProjectScopeStore.getState().setScopeId('project-lofiaistudio');

    expect(useProjectScopeStore.getState().scopeId).toBe('project-lofiaistudio');
    expect(persisted()).toBe('project-lofiaistudio');
  });

  it('trims, so a padded id still matches a project', () => {
    useProjectScopeStore.getState().setScopeId('  project-internal  ');

    expect(useProjectScopeStore.getState().scopeId).toBe('project-internal');
  });

  it('reads its own value back on reload', async () => {
    localStorage.setItem(STORAGE_KEYS.projectScope, JSON.stringify('project-ai-clips'));

    // The store is created at import time, so a fresh module registry is what a reload looks like.
    vi.resetModules();
    const reloaded = await import('./projectScopeStore');

    expect(reloaded.useProjectScopeStore.getState().scopeId).toBe('project-ai-clips');
  });

  it("migrates the Tasks board's retired key when this store has no value", async () => {
    localStorage.setItem(STORAGE_KEYS.tasks.projectId, JSON.stringify('project-internal'));

    vi.resetModules();
    const reloaded = await import('./projectScopeStore');

    expect(reloaded.useProjectScopeStore.getState().scopeId).toBe('project-internal');
  });

  it('prefers its own value over the legacy key', async () => {
    localStorage.setItem(STORAGE_KEYS.tasks.projectId, JSON.stringify('project-internal'));
    localStorage.setItem(STORAGE_KEYS.projectScope, JSON.stringify('project-lofiaistudio'));

    vi.resetModules();
    const reloaded = await import('./projectScopeStore');

    expect(reloaded.useProjectScopeStore.getState().scopeId).toBe('project-lofiaistudio');
  });

  it('ignores a legacy value that is not a string', async () => {
    // A key holding an object would otherwise become the scope id `[object Object]`.
    localStorage.setItem(STORAGE_KEYS.tasks.projectId, JSON.stringify({ id: 'x' }));

    vi.resetModules();
    const reloaded = await import('./projectScopeStore');

    expect(reloaded.useProjectScopeStore.getState().scopeId).toBe('');
  });
});

describe('projectIdForCreate', () => {
  it('stamps a new record with the selected project', () => {
    useProjectScopeStore.getState().setScopeId('project-lofiaistudio');

    expect(projectIdForCreate()).toBe('project-lofiaistudio');
  });

  it('falls back to Internal under All projects, so nothing is created unattributed', () => {
    // The locked rule: there is no "no project" state, and a studio-wide resource lives in Internal.
    expect(projectIdForCreate()).toBe('project-internal');
  });

  it('trims, so a padded stored value is still a usable id', () => {
    useProjectScopeStore.setState({ scopeId: '  project-internal  ' });

    expect(projectIdForCreate()).toBe('project-internal');
  });
});
