import { describe, expect, it } from 'vitest';
import { filterAndSortVideoHistory, type VideoHistoryFilterOptions } from './videoHistoryFilter';
import type { GeneratedVideo } from '@/stores/videoStore';

const video = (overrides: Partial<GeneratedVideo> & { id: string }): GeneratedVideo => ({
  url: `video-${overrides.id}.mp4`,
  prompt: '',
  params: {},
  modelId: 'm1',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  duration: 0,
  frames: 0,
  ...overrides,
});

const baseOptions: Omit<VideoHistoryFilterOptions, 'searchQuery' | 'sortBy' | 'showStarsOnly'> = {
  isStarred: () => false,
  getTags: () => [],
};

describe('filterAndSortVideoHistory', () => {
  const history: GeneratedVideo[] = [
    video({
      id: 'a',
      prompt: 'sunset timelapse',
      timestamp: new Date('2026-01-03T00:00:00Z'),
      duration: 8,
      frames: 120,
    }),
    video({ id: 'b', prompt: 'ocean waves', timestamp: new Date('2026-01-02T00:00:00Z'), duration: 4, frames: 60 }),
    video({ id: 'c', prompt: 'city night', timestamp: new Date('2026-01-01T00:00:00Z'), duration: 12, frames: 90 }),
  ];

  it('sorts newest/oldest', () => {
    const opts = { ...baseOptions, searchQuery: '', showStarsOnly: false };
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'newest' }).map((v) => v.id)).toEqual(['a', 'b', 'c']);
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'oldest' }).map((v) => v.id)).toEqual(['c', 'b', 'a']);
  });

  it('sorts by duration and frames', () => {
    const opts = { ...baseOptions, searchQuery: '', showStarsOnly: false };
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'duration-asc' }).map((v) => v.id)).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'duration-desc' }).map((v) => v.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'frames-asc' }).map((v) => v.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(filterAndSortVideoHistory(history, { ...opts, sortBy: 'frames-desc' }).map((v) => v.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
  });

  it('filters by prompt and tags (case-insensitive)', () => {
    const opts = { ...baseOptions, sortBy: 'newest' as const, showStarsOnly: false };
    expect(filterAndSortVideoHistory(history, { ...opts, searchQuery: 'WAVES' }).map((v) => v.id)).toEqual(['b']);
    expect(
      filterAndSortVideoHistory(history, {
        ...opts,
        searchQuery: 'night',
        getTags: (id) => (id === 'c' ? ['night'] : []),
      }).map((v) => v.id),
    ).toEqual(['c']);
    expect(filterAndSortVideoHistory(history, { ...opts, searchQuery: 'nomatch', getTags: () => [] })).toEqual([]);
  });

  it('filters to starred only', () => {
    const starred = filterAndSortVideoHistory(history, {
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: true,
      isStarred: (id) => id === 'b',
      getTags: () => [],
    });
    expect(starred.map((v) => v.id)).toEqual(['b']);
  });

  it('does not mutate the input array', () => {
    const original = [...history];
    filterAndSortVideoHistory(history, { ...baseOptions, searchQuery: '', sortBy: 'oldest', showStarsOnly: false });
    expect(history).toEqual(original);
  });
});
