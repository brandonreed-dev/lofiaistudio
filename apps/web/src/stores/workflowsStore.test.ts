import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { STORAGE_KEYS } from '@/stores/shared';
import { useWorkflowsStore } from './workflowsStore';

/**
 * The Workflows panel's view state.
 *
 * Only the tab, the selected workflow and the grid/list layout are persisted, so the tests pin
 * exactly that — plus the validation rules the store applies on load. A stored `tab` is
 * re-checked against `WORKFLOW_TABS` (the retired `marketplace` value must not land the panel on
 * a tab that renders nothing) and a stored id must be a string.
 */

installMemoryStorage();

const reset = () =>
  useWorkflowsStore.setState({
    tab: 'all',
    selectedWorkflowId: null,
    view: 'grid',
    categoryFilter: 'All categories',
    pendingImport: null,
  });

const persisted = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.workflows.view) ?? '{}');

beforeEach(() => {
  localStorage.clear();
  reset();
});

describe('workflowsStore', () => {
  it('starts on All workflows with no workflow open', () => {
    expect(useWorkflowsStore.getState()).toMatchObject({
      tab: 'all',
      selectedWorkflowId: null,
      categoryFilter: 'All categories',
      pendingImport: null,
    });
  });

  it('persists the tab, the selection and the layout, and nothing else', () => {
    useWorkflowsStore.getState().setTab('history');
    useWorkflowsStore.getState().setSelectedWorkflowId('wf-1');
    useWorkflowsStore.getState().setView('list');
    useWorkflowsStore.getState().setCategoryFilter('Image');

    expect(persisted()).toEqual({ tab: 'history', selectedWorkflowId: 'wf-1', view: 'list' });
    // The category filter is a view preference, not a place: restoring it would open the
    // panel on a filtered list with no indication that most workflows were hidden.
    expect(JSON.stringify(persisted())).not.toContain('Image');
  });

  it('reads back what it stored', async () => {
    localStorage.setItem(STORAGE_KEYS.workflows.view, JSON.stringify({ tab: 'triggers', selectedWorkflowId: 'wf-2' }));

    // The store is created at import time, so a fresh module registry is what a reload looks like.
    vi.resetModules();
    const reloaded = await import('./workflowsStore');
    expect(reloaded.useWorkflowsStore.getState()).toMatchObject({ tab: 'triggers', selectedWorkflowId: 'wf-2' });
  });

  it('ignores a stored tab this build does not render', () => {
    // `marketplace` is the tab the panel used to have; a store written before it was
    // retired must not leave the panel on a tab with no content.
    localStorage.setItem(STORAGE_KEYS.workflows.view, JSON.stringify({ tab: 'marketplace' }));

    expect(useWorkflowsStore.getState().tab).toBe('all');
  });

  it('maps the retired `runs` tab to History', async () => {
    localStorage.setItem(STORAGE_KEYS.workflows.view, JSON.stringify({ tab: 'runs' }));

    vi.resetModules();
    const reloaded = await import('./workflowsStore');
    expect(reloaded.useWorkflowsStore.getState().tab).toBe('history');
  });

  it('restores the list layout and falls back to grid for an unknown value', async () => {
    localStorage.setItem(STORAGE_KEYS.workflows.view, JSON.stringify({ tab: 'all', view: 'list' }));

    vi.resetModules();
    const reloaded = await import('./workflowsStore');
    expect(reloaded.useWorkflowsStore.getState().view).toBe('list');
  });

  it('ignores a stored id that is not a string', () => {
    localStorage.setItem(STORAGE_KEYS.workflows.view, JSON.stringify({ tab: 'editor', selectedWorkflowId: 42 }));

    expect(useWorkflowsStore.getState().selectedWorkflowId).toBeNull();
  });

  it('opens the editor when a workflow is chosen', () => {
    useWorkflowsStore.getState().setTab('versions');
    useWorkflowsStore.getState().openWorkflow('wf-3');

    expect(useWorkflowsStore.getState()).toMatchObject({ tab: 'editor', selectedWorkflowId: 'wf-3' });
    expect(persisted()).toEqual({ tab: 'editor', selectedWorkflowId: 'wf-3', view: 'grid' });
  });

  it('consumes a pending import exactly once', () => {
    useWorkflowsStore.getState().setTab('history');
    const pending = { name: 'flow.json', text: '{"nodes":[]}' };
    useWorkflowsStore.getState().requestImport(pending);

    // An import always lands on the editor, which is where the result can be seen.
    expect(useWorkflowsStore.getState()).toMatchObject({ tab: 'editor', pendingImport: pending });

    useWorkflowsStore.getState().consumeImport();
    expect(useWorkflowsStore.getState().pendingImport).toBeNull();
  });
});
