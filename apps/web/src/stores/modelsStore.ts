import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { ModelFilters, ModelViewMode } from '@/components/panels/models/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Models panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the layout (the
 * filter bar toggles it, the table/grid renders it) and the four filter axes
 * (the filter bar sets them, the list, the counts and the empty state read
 * them). The selected model — which the drawer, the table and the grid all need
 * — stays at the panel root, because it is also the app-wide model selection's
 * staging point.
 *
 * The layout is persisted, so reopening the panel returns to the view you left
 * (the same choice `tasksStore` and `projectsStore` make). Filters are not: a
 * stale search that hides every model is a worse greeting than a full list.
 *
 * Server state (the models themselves, the catalog and the downloads) is *not*
 * here — those are react-query's (`lib/queries/models.ts`, `downloads.ts`).
 */
interface PersistedView {
  view: ModelViewMode;
}

interface ModelsState extends ModelFilters {
  view: ModelViewMode;
  setView: (view: ModelViewMode) => void;
  setSearch: (search: string) => void;
  setModality: (modality: ModelFilters['modality']) => void;
  setRuntime: (runtime: ModelFilters['runtime']) => void;
  setStatus: (status: ModelFilters['status']) => void;
  clearFilters: () => void;
}

const EMPTY_FILTERS: ModelFilters = { search: '', modality: 'all', runtime: 'all', status: 'all' };

function readPersistedView(): ModelViewMode {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.models.view, {});
  return stored.view === 'grid' ? 'grid' : 'list';
}

export const useModelsStore = create<ModelsState>((set) => ({
  ...EMPTY_FILTERS,
  view: readPersistedView(),

  setView: (view) => {
    set({ view });
    writeJsonStorage(STORAGE_KEYS.models.view, { view } satisfies PersistedView);
  },

  setSearch: (search) => set({ search }),
  setModality: (modality) => set({ modality }),
  setRuntime: (runtime) => set({ runtime }),
  setStatus: (status) => set({ status }),
  clearFilters: () => set({ ...EMPTY_FILTERS }),
}));
