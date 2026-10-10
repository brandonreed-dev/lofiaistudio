import type { GeneratedVideo, VideoSortOption } from '@/stores/videoStore';

/**
 * Pure history filtering/sorting for the video panel. The sort/filter *state*
 * lives in the store's `createSortFilterSlice`; this module only applies it.
 */
export interface VideoHistoryFilterOptions {
  searchQuery: string;
  sortBy: VideoSortOption;
  showStarsOnly: boolean;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
}

export function filterAndSortVideoHistory(
  history: GeneratedVideo[],
  { searchQuery, sortBy, showStarsOnly, isStarred, getTags }: VideoHistoryFilterOptions,
): GeneratedVideo[] {
  let results = [...history];
  if (showStarsOnly) results = results.filter((video) => isStarred(video.id));
  const query = searchQuery.trim().toLowerCase();
  if (query) {
    results = results.filter(
      (video) =>
        video.prompt.toLowerCase().includes(query) ||
        getTags(video.id).some((tag) => tag.toLowerCase().includes(query)),
    );
  }

  results.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
      case 'duration-asc':
        return a.duration - b.duration;
      case 'duration-desc':
        return b.duration - a.duration;
      case 'frames-asc':
        return a.frames - b.frames;
      case 'frames-desc':
        return b.frames - a.frames;
      default:
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    }
  });
  return results;
}
