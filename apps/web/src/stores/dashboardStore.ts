import { create } from 'zustand';
import type { DashboardRange, Modality } from '@lofiaistudio/shared';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from '@/stores/shared';
import type { DashboardMetric, DashboardRunFilter, LeaderboardSortKey } from '@/components/panels/dashboard/types';

/**
 * The Dashboard's view state.
 *
 * Only what crosses components lives here: the range and comparison toggle drive
 * four cards, the chart metric drives the KPI grid and the chart, the hidden
 * modalities drive the chart and its legend, the sort/filter drive the two
 * tables, and the selected model is the one details drawer.
 *
 * Server state (summary, metrics, runs, runtimes, collections) stays in React
 * Query — this store is UI only, like `modelsStore` and `tasksStore`.
 *
 * `{ range, metric, compare }` persist so reopening the Dashboard returns to the
 * view you left; filters and the drawer do not.
 */

interface PersistedView {
  range: DashboardRange;
  metric: DashboardMetric;
  compare: boolean;
}

interface DashboardState {
  range: DashboardRange;
  metric: DashboardMetric;
  compare: boolean;
  hiddenModalities: Modality[];
  runStatus: DashboardRunFilter;
  sortKey: LeaderboardSortKey;
  sortDirection: 1 | -1;
  selectedModelKey: string | null;
  setRange: (range: DashboardRange) => void;
  setMetric: (metric: DashboardMetric) => void;
  setCompare: (compare: boolean) => void;
  toggleModality: (modality: Modality) => void;
  setRunStatus: (status: DashboardRunFilter) => void;
  setSort: (key: LeaderboardSortKey) => void;
  selectModel: (key: string | null) => void;
}

const DEFAULTS: PersistedView = { range: '7d', metric: 'requests', compare: true };

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.dashboard.view, {});
  const range: DashboardRange =
    stored.range === 'today' || stored.range === '7d' || stored.range === '30d' || stored.range === '90d'
      ? stored.range
      : DEFAULTS.range;
  const metric: DashboardMetric =
    stored.metric === 'requests' ||
    stored.metric === 'tokens' ||
    stored.metric === 'computeMs' ||
    stored.metric === 'assets'
      ? stored.metric
      : DEFAULTS.metric;
  return { range, metric, compare: typeof stored.compare === 'boolean' ? stored.compare : DEFAULTS.compare };
}

function persistView(state: DashboardState): void {
  writeJsonStorage(STORAGE_KEYS.dashboard.view, {
    range: state.range,
    metric: state.metric,
    compare: state.compare,
  } satisfies PersistedView);
}

const persisted = readPersistedView();

export const useDashboardStore = create<DashboardState>((set, get) => ({
  ...persisted,
  hiddenModalities: [],
  runStatus: 'all',
  sortKey: 'requests',
  sortDirection: -1,
  selectedModelKey: null,

  setRange: (range) => {
    set({ range });
    persistView(get());
  },
  setMetric: (metric) => {
    set({ metric });
    persistView(get());
  },
  setCompare: (compare) => {
    set({ compare });
    persistView(get());
  },
  toggleModality: (modality) =>
    set((state) => ({
      hiddenModalities: state.hiddenModalities.includes(modality)
        ? state.hiddenModalities.filter((entry) => entry !== modality)
        : [...state.hiddenModalities, modality],
    })),
  setRunStatus: (runStatus) => set({ runStatus }),
  setSort: (key) =>
    set((state) => ({
      sortKey: key,
      sortDirection: state.sortKey === key ? ((state.sortDirection * -1) as 1 | -1) : key === 'model' ? 1 : -1,
    })),
  selectModel: (selectedModelKey) => set({ selectedModelKey }),
}));
