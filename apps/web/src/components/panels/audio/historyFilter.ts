import type { AudioResult, AudioSortOption } from '@/stores/audioStore';
import type { HistoryKindFilter } from './types';

/**
 * Pure history filtering/sorting for the audio panel. Kept out of components so
 * it can be unit-tested and reused (the sort/filter *state* lives in the store's
 * `createSortFilterSlice`; this module only applies it).
 */
export interface HistoryFilterOptions {
  searchQuery: string;
  sortBy: AudioSortOption;
  showStarsOnly: boolean;
  /** All / Speech / Spoken — filters on the result kind, not its contents. */
  kind: HistoryKindFilter;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
}

function matchesQuery(result: AudioResult, query: string, getTags: (id: string) => string[]): boolean {
  const q = query.toLowerCase();
  const data = result.data;
  if (data.text.toLowerCase().includes(q)) return true;
  const subject = result.type === 'transcription' ? result.data.audioFileName : result.data.voice;
  if (subject.toLowerCase().includes(q)) return true;
  return getTags(data.id).some((tag) => tag.toLowerCase().includes(q));
}

export function filterAndSortAudioHistory(
  history: AudioResult[],
  { searchQuery, sortBy, showStarsOnly, kind, isStarred, getTags }: HistoryFilterOptions,
): AudioResult[] {
  let results = [...history];
  if (kind !== 'all') {
    const wanted = kind === 'stt' ? 'transcription' : 'synthesis';
    results = results.filter((result) => result.type === wanted);
  }
  if (showStarsOnly) results = results.filter((r) => isStarred(r.data.id));
  if (searchQuery.trim()) results = results.filter((r) => matchesQuery(r, searchQuery.trim(), getTags));

  results.sort((a, b) => {
    const aTime = new Date(a.data.timestamp).getTime();
    const bTime = new Date(b.data.timestamp).getTime();
    switch (sortBy) {
      case 'oldest':
        return aTime - bTime;
      case 'duration-asc':
        return a.data.duration - b.data.duration;
      case 'duration-desc':
        return b.data.duration - a.data.duration;
      default:
        return bTime - aTime;
    }
  });
  return results;
}
