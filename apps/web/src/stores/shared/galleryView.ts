import type { SliceCreator, SliceImplementation } from './starredItems';

/** Shared gallery density options. */
export type GalleryDensity = 'compact' | 'comfortable' | 'spacious';

/** Gallery density type re-exported under the legacy alias name. */
export type Density = GalleryDensity;

export interface SortFilterSlice<TSort extends string> {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: TSort;
  setSortBy: (sort: TSort) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (show: boolean) => void;
}

export function createSortFilterSlice<TStore extends object, TSort extends string>(
  options: { defaultSort: TSort }
): SliceCreator<TStore, SortFilterSlice<TSort>> {
  const implementation: SliceImplementation<SortFilterSlice<TSort>> = (set) => ({
    searchQuery: '',
    setSearchQuery: (searchQuery) => set({ searchQuery }),
    sortBy: options.defaultSort,
    setSortBy: (sortBy) => set({ sortBy }),
    showStarsOnly: false,
    setShowStarsOnly: (showStarsOnly) => set({ showStarsOnly }),
  });

  return implementation as unknown as SliceCreator<TStore, SortFilterSlice<TSort>>;
}

export interface GalleryDisplaySlice<TViewMode extends string> {
  viewMode: TViewMode;
  setViewMode: (mode: TViewMode) => void;
  density: GalleryDensity;
  setDensity: (density: GalleryDensity) => void;
}

export function createGalleryDisplaySlice<TStore extends object, TViewMode extends string>(
  options: { defaultViewMode: TViewMode }
): SliceCreator<TStore, GalleryDisplaySlice<TViewMode>> {
  const implementation: SliceImplementation<GalleryDisplaySlice<TViewMode>> = (set) => ({
    viewMode: options.defaultViewMode,
    setViewMode: (viewMode) => set({ viewMode }),
    density: 'comfortable',
    setDensity: (density) => set({ density }),
  });

  return implementation as unknown as SliceCreator<TStore, GalleryDisplaySlice<TViewMode>>;
}
