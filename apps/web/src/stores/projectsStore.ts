import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { ProjectEnvFilter, ProjectGalleryView, ProjectStatusFilter } from '@/components/panels/projects/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Projects gallery's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the grid/list
 * layout (the header toggles it, the grid renders it), the two filters (the filter
 * bar sets them, the grid and the counts read them) and the selection (the cards
 * and the bulk bar both read and write it). Everything else — the search text, the
 * editor's environment filter, the resource picker — is colocated with the one
 * component that reads it, per `docs/panel-refactor-pattern.md`.
 *
 * The layout is persisted, so reopening the panel returns to the view you left it
 * in (the same choice `workflowsStore` makes for its tab).
 *
 * Server state (the projects themselves) is *not* here — that is react-query's
 * (`lib/queries/collections.ts`).
 */
interface PersistedView {
  view: ProjectGalleryView;
}

interface ProjectsState {
  view: ProjectGalleryView;
  statusFilter: ProjectStatusFilter;
  envFilter: ProjectEnvFilter;
  /** The gallery search box. */
  query: string;
  /** Ids ticked in the gallery; drives the bulk bar. */
  selectedIds: string[];
  setView: (view: ProjectGalleryView) => void;
  setStatusFilter: (filter: ProjectStatusFilter) => void;
  setEnvFilter: (filter: ProjectEnvFilter) => void;
  setQuery: (query: string) => void;
  toggleSelected: (id: string) => void;
  setSelected: (ids: string[]) => void;
  clearSelected: () => void;
}

const PERSISTED_DEFAULTS: PersistedView = { view: 'grid' };

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.projects.view, {});
  return { view: stored.view === 'list' ? 'list' : PERSISTED_DEFAULTS.view };
}

function persistView(state: ProjectsState): void {
  writeJsonStorage(STORAGE_KEYS.projects.view, { view: state.view } satisfies PersistedView);
}

const persisted = readPersistedView();

export const useProjectsStore = create<ProjectsState>((set, get) => ({
  view: persisted.view,
  statusFilter: 'all',
  envFilter: 'all',
  query: '',
  selectedIds: [],

  setView: (view) => {
    set({ view });
    persistView(get());
  },

  setStatusFilter: (statusFilter) => set({ statusFilter }),

  setEnvFilter: (envFilter) => set({ envFilter }),

  setQuery: (query) => set({ query }),

  toggleSelected: (id) =>
    set((state) => ({
      selectedIds: state.selectedIds.includes(id)
        ? state.selectedIds.filter((candidate) => candidate !== id)
        : [...state.selectedIds, id],
    })),

  setSelected: (selectedIds) => set({ selectedIds }),

  clearSelected: () => set({ selectedIds: [] }),
}));
