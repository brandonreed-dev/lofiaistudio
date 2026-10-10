import { describe, expect, it } from 'vitest';
import { filterAndSortImages, type ImageHistoryFilterOptions } from './imageHistoryFilter';
import type { GeneratedImage } from '@/stores/imageStore';

const image = (overrides: Partial<GeneratedImage> & { id: string }): GeneratedImage => ({
  url: `img-${overrides.id}.png`,
  prompt: '',
  params: { width: 512, height: 512, steps: 20, cfgScale: 7.5 },
  modelId: 'm1',
  timestamp: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const baseOptions: Omit<ImageHistoryFilterOptions, 'searchQuery' | 'sortBy' | 'showStarsOnly'> = {
  isStarred: () => false,
  getTags: () => [],
};

describe('filterAndSortImages', () => {
  const images: GeneratedImage[] = [
    image({
      id: 'a',
      prompt: 'a sunset',
      timestamp: new Date('2026-01-03T00:00:00Z'),
      seed: 10,
      params: { width: 1024, height: 1024, steps: 30, cfgScale: 7 },
    }),
    image({
      id: 'b',
      prompt: 'a cat',
      timestamp: new Date('2026-01-02T00:00:00Z'),
      seed: 5,
      params: { width: 512, height: 512, steps: 20, cfgScale: 7 },
    }),
    image({
      id: 'c',
      prompt: 'a dog',
      timestamp: new Date('2026-01-01T00:00:00Z'),
      seed: 20,
      params: { width: 512, height: 768, steps: 10, cfgScale: 7 },
    }),
  ];

  it('sorts newest/oldest', () => {
    const opts = { ...baseOptions, searchQuery: '', showStarsOnly: false };
    expect(filterAndSortImages(images, { ...opts, sortBy: 'newest' }).map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(filterAndSortImages(images, { ...opts, sortBy: 'oldest' }).map((i) => i.id)).toEqual(['c', 'b', 'a']);
  });

  it('sorts by seed, resolution, and steps', () => {
    const opts = { ...baseOptions, searchQuery: '', showStarsOnly: false };
    expect(filterAndSortImages(images, { ...opts, sortBy: 'seed-asc' }).map((i) => i.seed)).toEqual([5, 10, 20]);
    expect(filterAndSortImages(images, { ...opts, sortBy: 'resolution-asc' }).map((i) => i.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(filterAndSortImages(images, { ...opts, sortBy: 'resolution-desc' }).map((i) => i.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
    expect(filterAndSortImages(images, { ...opts, sortBy: 'steps-asc' }).map((i) => i.id)).toEqual(['c', 'b', 'a']);
    expect(filterAndSortImages(images, { ...opts, sortBy: 'steps-desc' }).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('filters by prompt and tags (case-insensitive)', () => {
    const opts = { ...baseOptions, sortBy: 'newest' as const, showStarsOnly: false };
    expect(filterAndSortImages(images, { ...opts, searchQuery: 'CAT' }).map((i) => i.id)).toEqual(['b']);
    expect(
      filterAndSortImages(images, {
        ...opts,
        searchQuery: 'landscape',
        getTags: (id) => (id === 'c' ? ['landscape'] : []),
      }).map((i) => i.id),
    ).toEqual(['c']);
    expect(
      filterAndSortImages(images, {
        ...opts,
        searchQuery: 'nomatch',
        getTags: (id) => (id === 'c' ? ['landscape'] : []),
      }),
    ).toEqual([]);
    expect(
      filterAndSortImages(images, {
        ...opts,
        searchQuery: 'LANDSCAPE',
        getTags: (id) => (id === 'a' ? ['landscape'] : []),
      }).map((i) => i.id),
    ).toEqual(['a']);
  });

  it('filters to starred only', () => {
    const starred = filterAndSortImages(images, {
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: true,
      isStarred: (id) => id === 'c',
      getTags: () => [],
    });
    expect(starred.map((i) => i.id)).toEqual(['c']);
  });

  it('does not mutate the input array', () => {
    const original = [...images];
    filterAndSortImages(images, { ...baseOptions, searchQuery: '', sortBy: 'oldest', showStarsOnly: false });
    expect(images).toEqual(original);
  });
});
