import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { AgentFilters, AgentViewMode } from '@/components/panels/agents/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Agents panel's view state.
 *
 * Only what crosses component boundaries lives here: the layout (the filter bar
 * toggles it, the grid and the list render it) and the filter axes (the bar sets
 * them; the KPIs, the grid, the counts and the empty state all read them).
 *
 * The layout is persisted so reopening the panel returns to the view you left —
 * the same choice `modelsStore`, `tasksStore` and `projectsStore` make. Filters are
 * not: a stale search that hides every agent is a worse greeting than a full roster.
 *
 * Server state (the agents, their runs, and the collections the association counts
 * come from) is *not* here — that is react-query's.
 */
interface PersistedView {
  view: AgentViewMode;
}

interface AgentsState extends AgentFilters {
  view: AgentViewMode;
  setView: (view: AgentViewMode) => void;
  setStatus: (status: AgentFilters['status']) => void;
  setSearch: (search: string) => void;
  setSort: (sort: AgentFilters['sort']) => void;
  setProject: (project: string) => void;
  setStarredOnly: (starredOnly: boolean) => void;
  clearFilters: () => void;
}

const EMPTY_FILTERS: AgentFilters = {
  status: 'all',
  search: '',
  sort: 'name',
  project: '',
  starredOnly: false,
};

function readPersistedView(): AgentViewMode {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.agents.view, {});
  return stored.view === 'list' ? 'list' : 'grid';
}

export const useAgentsStore = create<AgentsState>((set) => ({
  ...EMPTY_FILTERS,
  view: readPersistedView(),

  setView: (view) => {
    set({ view });
    writeJsonStorage(STORAGE_KEYS.agents.view, { view } satisfies PersistedView);
  },

  setStatus: (status) => set({ status }),
  setSearch: (search) => set({ search }),
  setSort: (sort) => set({ sort }),
  setProject: (project) => set({ project }),
  setStarredOnly: (starredOnly) => set({ starredOnly }),
  clearFilters: () => set({ ...EMPTY_FILTERS }),
}));
