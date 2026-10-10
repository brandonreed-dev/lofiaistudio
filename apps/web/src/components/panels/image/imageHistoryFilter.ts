import type { GeneratedImage, ImageSortOption } from '@/stores/imageStore';

/**
 * Pure history filtering/sorting for the image panel. The sort/filter *state*
 * lives in the store's `createSortFilterSlice`; this module only applies it.
 */
export interface ImageHistoryFilterOptions {
  searchQuery: string;
  sortBy: ImageSortOption;
  showStarsOnly: boolean;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
}

function imageArea(image: GeneratedImage): number {
  return (image.params.width ?? 0) * (image.params.height ?? 0);
}

export function filterAndSortImages(
  images: GeneratedImage[],
  { searchQuery, sortBy, showStarsOnly, isStarred, getTags }: ImageHistoryFilterOptions,
): GeneratedImage[] {
  let results = [...images];
  if (showStarsOnly) results = results.filter((image) => isStarred(image.id));
  const query = searchQuery.trim().toLowerCase();
  if (query) {
    results = results.filter(
      (image) =>
        image.prompt.toLowerCase().includes(query) ||
        getTags(image.id).some((tag) => tag.toLowerCase().includes(query)),
    );
  }

  results.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      case 'seed-asc':
        return (a.seed ?? 0) - (b.seed ?? 0);
      case 'seed-desc':
        return (b.seed ?? 0) - (a.seed ?? 0);
      case 'resolution-asc':
        return imageArea(a) - imageArea(b);
      case 'resolution-desc':
        return imageArea(b) - imageArea(a);
      case 'steps-asc':
        return (a.params.steps ?? 0) - (b.params.steps ?? 0);
      case 'steps-desc':
        return (b.params.steps ?? 0) - (a.params.steps ?? 0);
      default:
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    }
  });
  return results;
}
