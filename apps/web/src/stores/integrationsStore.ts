import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type {
  IntegrationCategory,
  IntegrationFilters,
  IntegrationViewMode,
} from '@/components/panels/integrations/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Integrations panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the layout (the
 * filter bar toggles it, the grid and the list render it), the category pill and
 * the filter bar's two axes (the pills, the filter bar, the counts and the empty
 * state all read them). The open row — which the cards, the menu and the lightbox
 * all need — stays at the panel root, because it is also what the drawer routes on.
 *
 * The layout is persisted so reopening the panel returns to the view you left (the
 * same choice `modelsStore`, `tasksStore` and `projectsStore` make). Filters are
 * not: a stale search that hides every integration is a worse greeting than a full
 * list.
 *
 * Server state (the six sources) is *not* here — that is react-query's.
 */
interface PersistedView {
  view: IntegrationViewMode;
}

interface IntegrationsState extends IntegrationFilters {
  view: IntegrationViewMode;
  category: IntegrationCategory;
  setView: (view: IntegrationViewMode) => void;
  setCategory: (category: IntegrationCategory) => void;
  setSearch: (search: string) => void;
  setStatus: (status: IntegrationFilters['status']) => void;
  setSort: (sort: IntegrationFilters['sort']) => void;
  clearFilters: () => void;
}

const EMPTY_FILTERS: IntegrationFilters = { search: '', status: 'all', sort: 'name' };

function readPersistedView(): IntegrationViewMode {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.integrations.view, {});
  return stored.view === 'list' ? 'list' : 'grid';
}

export const useIntegrationsStore = create<IntegrationsState>((set) => ({
  ...EMPTY_FILTERS,
  view: readPersistedView(),
  category: 'all',

  setView: (view) => {
    set({ view });
    writeJsonStorage(STORAGE_KEYS.integrations.view, { view } satisfies PersistedView);
  },

  setCategory: (category) => set({ category }),
  setSearch: (search) => set({ search }),
  setStatus: (status) => set({ status }),
  setSort: (sort) => set({ sort }),
  // The category pill is a *view* choice, so clearing the filters keeps it.
  clearFilters: () => set({ ...EMPTY_FILTERS }),
}));
