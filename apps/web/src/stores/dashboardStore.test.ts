import { beforeEach, describe, expect, it } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { useDashboardStore } from './dashboardStore';
import { STORAGE_KEYS } from './shared';

installMemoryStorage();

/**
 * The store's state is real; only localStorage is reset per test. Persisted
 * `{ range, metric, compare }` is read at module load, so the assertions below
 * check what the actions *write*, which is the contract that survives a reload.
 */
beforeEach(() => {
  localStorage.clear();
  useDashboardStore.setState({
    range: '7d',
    metric: 'requests',
    compare: true,
    hiddenModalities: [],
    runStatus: 'all',
    sortKey: 'requests',
    sortDirection: -1,
    selectedModelKey: null,
  });
});

function persisted(): Record<string, unknown> {
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.dashboard.view) ?? '{}') as Record<string, unknown>;
}

describe('dashboardStore', () => {
  it('persists the range, chart metric and comparison toggle', () => {
    useDashboardStore.getState().setRange('30d');
    useDashboardStore.getState().setMetric('computeMs');
    useDashboardStore.getState().setCompare(false);

    expect(persisted()).toEqual({ range: '30d', metric: 'computeMs', compare: false });
  });

  it('toggles a modality off and back on', () => {
    useDashboardStore.getState().toggleModality('image');
    expect(useDashboardStore.getState().hiddenModalities).toEqual(['image']);

    useDashboardStore.getState().toggleModality('image');
    expect(useDashboardStore.getState().hiddenModalities).toEqual([]);
  });

  it('flips direction when the same leaderboard column is clicked again', () => {
    useDashboardStore.getState().setSort('requests');
    expect(useDashboardStore.getState().sortDirection).toBe(1);

    useDashboardStore.getState().setSort('requests');
    expect(useDashboardStore.getState().sortDirection).toBe(-1);
  });

  it('starts a new column ascending for names and descending for numbers', () => {
    useDashboardStore.getState().setSort('model');
    expect(useDashboardStore.getState().sortDirection).toBe(1);

    useDashboardStore.getState().setSort('latency');
    expect(useDashboardStore.getState().sortDirection).toBe(-1);
  });

  it('keeps filters and the drawer out of persistence', () => {
    useDashboardStore.getState().setRange('30d');
    useDashboardStore.getState().setRunStatus('failed');
    useDashboardStore.getState().selectModel('ollama:gemma');

    expect(useDashboardStore.getState().runStatus).toBe('failed');
    expect(useDashboardStore.getState().selectedModelKey).toBe('ollama:gemma');
    // Persisted view is still only the three view choices.
    expect(persisted()).toEqual({ range: '30d', metric: 'requests', compare: true });
  });
});
