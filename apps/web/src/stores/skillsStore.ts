import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { SkillFilters, SkillPanelTab, SkillViewMode } from '@/components/panels/skills/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Skills panel's view state.
 *
 * Only what crosses component boundaries lives here: the tab and layout (the header toggles
 * them; the table, the grid and the tab strip render them), the filter axes (the filter bar
 * sets them; the counts, the table and the empty state all read them) and the bulk selection.
 *
 * The layout and tab are persisted so reopening the panel returns to the view you left — the
 * same choice `agentsStore`, `modelsStore` and `tasksStore` make. The filters are not: a
 * stale search that hides every skill is a worse greeting than a full list.
 *
 * Server state (the skills, their runs, their versions, the runtimes) is *not* here — that is
 * react-query's.
 */

interface PersistedView {
  view: SkillViewMode;
  tab: SkillPanelTab;
}

interface SkillsState extends SkillFilters {
  view: SkillViewMode;
  /** Skill ids ticked in the list, for the bulk actions. Deliberately not persisted. */
  selection: string[];
  setView: (view: SkillViewMode) => void;
  setTab: (tab: SkillPanelTab) => void;
  setSearch: (search: string) => void;
  setCategory: (category: string) => void;
  setExecution: (execution: string) => void;
  setStatus: (status: SkillFilters['status']) => void;
  setStarredOnly: (starredOnly: boolean) => void;
  setSort: (sort: SkillFilters['sort']) => void;
  clearFilters: () => void;
  toggleSelected: (skillId: string) => void;
  setSelection: (skillIds: string[]) => void;
}

const EMPTY_FILTERS: Omit<SkillFilters, 'tab'> = {
  search: '',
  category: '',
  execution: '',
  status: 'all',
  starredOnly: false,
  sort: 'name',
};

/** The tab a stored view names, or `installed` — the panel's own default. */
function isTab(value: unknown): value is SkillPanelTab {
  return value === 'installed' || value === 'custom' || value === 'categories' || value === 'history';
}

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.skills.view, {});
  return {
    view: stored.view === 'grid' ? 'grid' : 'table',
    tab: isTab(stored.tab) ? stored.tab : 'installed',
  };
}

export const useSkillsStore = create<SkillsState>((set, get) => {
  const persisted = readPersistedView();
  const persist = () =>
    writeJsonStorage(STORAGE_KEYS.skills.view, { view: get().view, tab: get().tab } satisfies PersistedView);

  return {
    ...EMPTY_FILTERS,
    tab: persisted.tab,
    view: persisted.view,
    selection: [],

    setView: (view) => {
      set({ view });
      persist();
    },

    /**
     * Switching tabs clears the selection.
     *
     * A bulk action must never reach a skill that is no longer on screen — and after a tab
     * change the visible set is a different one.
     */
    setTab: (tab) => {
      set({ tab, selection: [] });
      persist();
    },

    setSearch: (search) => set({ search }),
    setCategory: (category) => set({ category }),
    setExecution: (execution) => set({ execution }),
    setStatus: (status) => set({ status }),
    setStarredOnly: (starredOnly) => set({ starredOnly }),
    setSort: (sort) => set({ sort }),
    clearFilters: () => set({ ...EMPTY_FILTERS }),

    toggleSelected: (skillId) =>
      set((state) => ({
        selection: state.selection.includes(skillId)
          ? state.selection.filter((id) => id !== skillId)
          : [...state.selection, skillId],
      })),
    setSelection: (selection) => set({ selection }),
  };
});
