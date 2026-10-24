import { create } from 'zustand';
import type { FileCategory, StorageFileInfo, StorageSource } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared';

/**
 * The Storage panel's state.
 *
 * Two things live here and nothing else:
 *
 * 1. **The source list**, because it is a *cross-panel contract*. The four
 *    generator panels' Save-to-Storage hooks
 *    (`panels/{image,video,audio,model3d}/hooks/use*SaveToStorage`) read
 *    `sources`, `activeSourceId`, `isLoadingSources` and call `loadSources()`, so
 *    those fields and actions are deliberately kept even though the same list is
 *    also readable as a query. Changing them is a change to four other panels.
 * 2. **The browsing view state** — where the user is and how they want to see it.
 *    The tabs, the breadcrumbs, the filter bar and the listing all read these, so
 *    none of them can be colocated in any single one of them.
 *
 * Server state is *not* here: the directory listing and a text file's contents are
 * react-query's (`lib/queries/storage.ts`), which is what makes a delete or an
 * upload refresh the listing by invalidation instead of a hand-rolled reload, and
 * removes the `isLoading*`/`*Error` bookkeeping this store used to carry.
 *
 * The layout is persisted so reopening the panel returns to the view you left
 * (`modelsStore`/`integrationsStore` make the same choice). The filter, the sort
 * and the search are not: a stale search that hides every file is a worse greeting
 * than a full list.
 */

export type { StorageFileInfo, StorageSource };

/**
 * Category filter: `all`, or one of the seven real file categories.
 *
 * `other` is included because the classifier genuinely returns it for anything
 * without a preview (`.safetensors`, `.bin`, `.onnx`) — without a pill for it,
 * those files could only ever be seen under "All".
 */
export type FileFilter = 'all' | FileCategory;

/** How the listing is ordered. Directories sort first whatever this says. */
export type StorageSort = 'date-desc' | 'date-asc' | 'name-asc' | 'size-desc';

export type StorageViewMode = 'grid' | 'list';

interface PersistedView {
  view: StorageViewMode;
}

interface StorageState {
  // Sources: the cross-panel contract
  sources: StorageSource[];
  activeSourceId: string | null;
  isLoadingSources: boolean;
  sourcesError: string | null;
  loadSources: () => Promise<void>;
  setActiveSource: (sourceId: string) => void;

  // Browsing view state
  currentPath: string;
  viewMode: StorageViewMode;
  filter: FileFilter;
  sort: StorageSort;
  search: string;
  /** The entry whose details are open in the rail. */
  selectedPath: string | null;
  /** The bulk selection (absolute paths), independent of `selectedPath`. */
  selectedPaths: string[];

  setPath: (path: string) => void;
  navigateUp: () => void;
  setViewMode: (mode: StorageViewMode) => void;
  setFilter: (filter: FileFilter) => void;
  setSort: (sort: StorageSort) => void;
  setSearch: (search: string) => void;
  selectPath: (path: string | null) => void;
  toggleSelect: (path: string) => void;
  setSelection: (paths: string[]) => void;
  clearSelection: () => void;
}

function readPersistedView(): StorageViewMode {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.storage.view, {});
  return stored.view === 'grid' ? 'grid' : 'list';
}

export const useStorageStore = create<StorageState>((set, get) => ({
  sources: [],
  activeSourceId: null,
  isLoadingSources: false,
  sourcesError: null,

  currentPath: '',
  viewMode: readPersistedView(),
  filter: 'all',
  sort: 'date-desc',
  search: '',
  selectedPath: null,
  selectedPaths: [],

  loadSources: async () => {
    set({ isLoadingSources: true, sourcesError: null });
    try {
      const sources = await api<StorageSource[]>('/api/storage/sources');
      set({ sources, isLoadingSources: false });
      // Auto-select the first source that actually exists on disk.
      if (sources.length > 0 && !get().activeSourceId) {
        const firstAvailable = sources.find((source) => source.exists) ?? sources[0];
        if (firstAvailable) set({ activeSourceId: firstAvailable.id });
      }
    } catch (error) {
      set({
        sourcesError: error instanceof Error ? error.message : 'Failed to load sources',
        isLoadingSources: false,
      });
    }
  },

  /**
   * Switching source resets the browse position. It deliberately does **not** load
   * anything: the directory query is keyed on `(activeSourceId, currentPath)` and
   * refetches itself.
   */
  setActiveSource: (sourceId) => {
    set({ activeSourceId: sourceId, currentPath: '', selectedPath: null, selectedPaths: [] });
  },

  setPath: (path) => set({ currentPath: path, selectedPath: null, selectedPaths: [] }),

  navigateUp: () => {
    const { currentPath } = get();
    if (!currentPath) return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    set({ currentPath: parts.join('/'), selectedPath: null, selectedPaths: [] });
  },

  setViewMode: (viewMode) => {
    set({ viewMode });
    writeJsonStorage(STORAGE_KEYS.storage.view, { view: viewMode } satisfies PersistedView);
  },

  setFilter: (filter) => set({ filter }),
  setSort: (sort) => set({ sort }),
  setSearch: (search) => set({ search }),
  selectPath: (selectedPath) => set({ selectedPath }),

  toggleSelect: (path) =>
    set((state) => ({
      selectedPaths: state.selectedPaths.includes(path)
        ? state.selectedPaths.filter((entry) => entry !== path)
        : [...state.selectedPaths, path],
    })),

  setSelection: (selectedPaths) => set({ selectedPaths }),
  clearSelection: () => set({ selectedPaths: [] }),
}));
