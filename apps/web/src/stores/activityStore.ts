import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from '@/stores/shared';
import type {
  ActivityDensity,
  ActivityFacetKey,
  ActivityFilters,
  ActivityPreset,
  ActivityRange,
  ActivitySortKey,
} from '@/components/panels/activity/types';

/**
 * The Activity panel's view state.
 *
 * What crosses components lives here: the range anchors the request, the filters
 * drive the facets, chart, log and presets at once, and the selected event is
 * shared by the log and the drawer (and the j/k hotkeys). Server state — the
 * events and the projects lookup — stays in React Query.
 *
 * `range`, `density` and `live` persist so reopening the panel returns to the
 * view you left; filters, sorting and the drawer do not (a stale filter that
 * hides every event is a worse greeting than a full list — the modelsStore rule).
 */

interface PersistedView {
  range: ActivityRange;
  density: ActivityDensity;
  live: boolean;
}

interface ActivityState {
  range: ActivityRange;
  density: ActivityDensity;
  live: boolean;
  /** When the current window was anchored. Changing it refetches the same range. */
  anchor: number;
  search: string;
  filters: ActivityFilters;
  preset: ActivityPreset;
  sortKey: ActivitySortKey;
  sortDirection: 1 | -1;
  visibleCount: number;
  /** A bucket the user zoomed into, as ISO strings. */
  window: { from: string; to: string } | null;
  selectedEventId: string | null;
  setRange: (range: ActivityRange) => void;
  setDensity: (density: ActivityDensity) => void;
  setLive: (live: boolean) => void;
  refresh: () => void;
  setSearch: (search: string) => void;
  toggleFacet: (facet: ActivityFacetKey, value: string) => void;
  setFacet: (facet: ActivityFacetKey, values: string[]) => void;
  clearFilters: () => void;
  applyPreset: (preset: ActivityPreset) => void;
  setSort: (key: ActivitySortKey) => void;
  setWindow: (window: { from: string; to: string } | null) => void;
  showMore: () => void;
  selectEvent: (id: string | null) => void;
}

const EMPTY_FILTERS: ActivityFilters = {
  types: [],
  statuses: [],
  models: [],
  entities: [],
  projects: [],
  environments: [],
};
const DEFAULT_VIEW: PersistedView = { range: '24h', density: 'detailed', live: false };
const PAGE_SIZE = 40;

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.activity.view, {});
  const range: ActivityRange =
    stored.range === '1h' || stored.range === '24h' || stored.range === '7d' || stored.range === '30d'
      ? stored.range
      : DEFAULT_VIEW.range;
  return {
    range,
    density: stored.density === 'compact' ? 'compact' : 'detailed',
    live: typeof stored.live === 'boolean' ? stored.live : DEFAULT_VIEW.live,
  };
}

function persistView(state: ActivityState): void {
  writeJsonStorage(STORAGE_KEYS.activity.view, {
    range: state.range,
    density: state.density,
    live: state.live,
  } satisfies PersistedView);
}

const persisted = readPersistedView();

export const useActivityStore = create<ActivityState>((set, get) => ({
  ...persisted,
  anchor: Date.now(),
  search: '',
  filters: EMPTY_FILTERS,
  preset: 'all',
  sortKey: 'time',
  sortDirection: -1,
  visibleCount: PAGE_SIZE,
  window: null,
  selectedEventId: null,

  setRange: (range) => {
    set({ range, anchor: Date.now(), window: null, visibleCount: PAGE_SIZE });
    persistView(get());
  },
  setDensity: (density) => {
    set({ density });
    persistView(get());
  },
  setLive: (live) => {
    set({ live, anchor: Date.now() });
    persistView(get());
  },
  refresh: () => set({ anchor: Date.now() }),

  setSearch: (search) => set({ search, preset: 'all', visibleCount: PAGE_SIZE }),
  toggleFacet: (facet, value) =>
    set((state) => {
      const current = state.filters[facet];
      const next = current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value];
      return {
        filters: { ...state.filters, [facet]: next },
        preset: 'all',
        visibleCount: PAGE_SIZE,
      };
    }),
  setFacet: (facet, values) =>
    set((state) => ({
      filters: { ...state.filters, [facet]: values },
      preset: 'all',
      visibleCount: PAGE_SIZE,
    })),
  clearFilters: () =>
    set({
      search: '',
      filters: EMPTY_FILTERS,
      preset: 'all',
      window: null,
      visibleCount: PAGE_SIZE,
    }),
  applyPreset: (preset) =>
    set({
      preset,
      search: '',
      filters: EMPTY_FILTERS,
      window: null,
      visibleCount: PAGE_SIZE,
    }),
  setSort: (key) =>
    set((state) => ({
      sortKey: key,
      sortDirection:
        state.sortKey === key ? ((state.sortDirection * -1) as 1 | -1) : key === 'type' || key === 'title' ? 1 : -1,
      visibleCount: PAGE_SIZE,
    })),
  setWindow: (window) => set({ window, visibleCount: PAGE_SIZE }),
  showMore: () => set((state) => ({ visibleCount: state.visibleCount + PAGE_SIZE })),
  selectEvent: (selectedEventId) => set({ selectedEventId }),
}));
