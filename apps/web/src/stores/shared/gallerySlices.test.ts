import { describe, it, expect, beforeEach } from 'vitest';
import { create } from 'zustand';
import {
  createStarredSlice,
  createTaggingSlice,
  createSortFilterSlice,
  createGalleryDisplaySlice,
  type StarredSlice,
  type TaggingSlice,
  type SortFilterSlice,
  type GalleryDisplaySlice,
} from './index';
import { installMemoryStorage } from './testStorage';

installMemoryStorage();

interface TestStore
  extends StarredSlice,
    TaggingSlice,
    SortFilterSlice<'newest' | 'oldest'>,
    GalleryDisplaySlice<'grid' | 'single'> {}

const useTestStore = create<TestStore>()((...a) => ({
  ...createStarredSlice<TestStore>({ storageKey: 'test-starred' })(...a),
  ...createTaggingSlice<TestStore>({ storageKey: 'test-tags' })(...a),
  ...createSortFilterSlice<TestStore, 'newest' | 'oldest'>({ defaultSort: 'newest' })(...a),
  ...createGalleryDisplaySlice<TestStore, 'grid' | 'single'>({ defaultViewMode: 'grid' })(...a),
}));

describe('createStarredSlice', () => {
  beforeEach(() => {
    localStorage.clear();
    useTestStore.setState({ tags: {}, starredIds: new Set() });
  });

  it('toggles stars on and off', () => {
    expect(useTestStore.getState().isStarred('a')).toBe(false);
    useTestStore.getState().toggleStar('a');
    expect(useTestStore.getState().isStarred('a')).toBe(true);
    useTestStore.getState().toggleStar('a');
    expect(useTestStore.getState().isStarred('a')).toBe(false);
  });

  it('persists starred ids across store re-creation', () => {
    useTestStore.getState().toggleStar('a');
    useTestStore.getState().toggleStar('b');
    expect(JSON.parse(localStorage.getItem('test-starred')!)).toEqual(['a', 'b']);
  });

  it('loads persisted ids into initial state', () => {
    localStorage.setItem('test-starred', JSON.stringify(['x']));
    const store = create<TestStore>()((...a) => ({
      ...createStarredSlice<TestStore>({ storageKey: 'test-starred' })(...a),
    }));
    expect(store.getState().isStarred('x')).toBe(true);
  });
});

describe('createTaggingSlice', () => {
  beforeEach(() => {
    localStorage.clear();
    useTestStore.setState({ tags: {}, starredIds: new Set() });
  });

  it('adds, reads, and removes tags', () => {
    useTestStore.getState().addTag('a', 'landscape');
    useTestStore.getState().addTag('a', 'night');
    expect(useTestStore.getState().getTags('a')).toEqual(['landscape', 'night']);
    useTestStore.getState().removeTag('a', 'landscape');
    expect(useTestStore.getState().getTags('a')).toEqual(['night']);
  });

  it('ignores duplicate and empty tags', () => {
    useTestStore.getState().addTag('a', 'same');
    useTestStore.getState().addTag('a', 'same');
    expect(useTestStore.getState().getTags('a')).toEqual(['same']);
    useTestStore.getState().addTag('a', '   ');
    expect(useTestStore.getState().getTags('a')).toEqual(['same']);
  });

  it('drops the map entry when the last tag is removed', () => {
    useTestStore.getState().addTag('a', 'only');
    useTestStore.getState().removeTag('a', 'only');
    expect(useTestStore.getState().tags).toEqual({});
  });

  it('persists tags across store re-creation', () => {
    useTestStore.getState().addTag('a', 'kept');
    expect(JSON.parse(localStorage.getItem('test-tags')!)).toEqual({ a: ['kept'] });
  });
});

describe('createSortFilterSlice + createGalleryDisplaySlice', () => {
  it('starts with defaults and accepts updates', () => {
    const s = useTestStore.getState();
    expect(s.searchQuery).toBe('');
    expect(s.sortBy).toBe('newest');
    expect(s.showStarsOnly).toBe(false);
    expect(s.viewMode).toBe('grid');
    expect(s.density).toBe('comfortable');

    useTestStore.getState().setSearchQuery('cat');
    useTestStore.getState().setSortBy('oldest');
    useTestStore.getState().setShowStarsOnly(true);
    useTestStore.getState().setViewMode('single');
    useTestStore.getState().setDensity('compact');

    const next = useTestStore.getState();
    expect(next.searchQuery).toBe('cat');
    expect(next.sortBy).toBe('oldest');
    expect(next.showStarsOnly).toBe(true);
    expect(next.viewMode).toBe('single');
    expect(next.density).toBe('compact');
  });
});
