import { describe, expect, it } from 'vitest';
import { filterAndSortAudioHistory, type HistoryFilterOptions } from './historyFilter';
import type { AudioResult } from '@/stores/audioStore';

const transcription = (id: string, text: string, duration: number, timestamp: string): AudioResult => ({
  type: 'transcription',
  data: { id, text, duration, audioFileName: `${id}.wav`, timestamp: new Date(timestamp) },
});

const synthesis = (id: string, text: string, duration: number, timestamp: string, voice = 'default'): AudioResult => ({
  type: 'synthesis',
  data: { id, text, duration, audioUrl: `speech-${id}.wav`, voice, timestamp: new Date(timestamp) },
});

const baseOptions: Omit<HistoryFilterOptions, 'searchQuery' | 'sortBy' | 'showStarsOnly'> = {
  kind: 'all',
  isStarred: () => false,
  getTags: () => [],
};

describe('filterAndSortAudioHistory', () => {
  const history: AudioResult[] = [
    transcription('t1', 'hello world', 5, '2026-01-03T00:00:00Z'),
    synthesis('s1', 'greeting audio', 10, '2026-01-02T00:00:00Z', 'narrator'),
    transcription('t2', 'goodbye', 2, '2026-01-01T00:00:00Z'),
  ];

  it('sorts newest first by default and oldest when requested', () => {
    const newest = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: false,
    });
    expect(newest.map((r) => r.data.id)).toEqual(['t1', 's1', 't2']);

    const oldest = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'oldest',
      showStarsOnly: false,
    });
    expect(oldest.map((r) => r.data.id)).toEqual(['t2', 's1', 't1']);
  });

  it('sorts by duration in both directions', () => {
    const asc = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'duration-asc',
      showStarsOnly: false,
    });
    expect(asc.map((r) => r.data.duration)).toEqual([2, 5, 10]);

    const desc = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'duration-desc',
      showStarsOnly: false,
    });
    expect(desc.map((r) => r.data.duration)).toEqual([10, 5, 2]);
  });

  it('filters by text, file/voice name, and tags (case-insensitive)', () => {
    const byText = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: 'HELLO',
      sortBy: 'newest',
      showStarsOnly: false,
    });
    expect(byText.map((r) => r.data.id)).toEqual(['t1']);

    const byVoice = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: 'narrator',
      sortBy: 'newest',
      showStarsOnly: false,
      getTags: () => [],
    });
    expect(byVoice.map((r) => r.data.id)).toEqual(['s1']);

    const tagged = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: 'demo',
      sortBy: 'newest',
      showStarsOnly: false,
      isStarred: (id) => id === 't1',
      getTags: (id) => (id === 't1' ? ['demo-clip'] : []),
    });
    expect(tagged.map((r) => r.data.id)).toEqual(['t1']);
  });

  it('filters to starred results only when showStarsOnly is set', () => {
    const starred = filterAndSortAudioHistory(history, {
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: true,
      isStarred: (id) => id === 's1',
      getTags: () => [],
    });
    expect(starred.map((r) => r.data.id)).toEqual(['s1']);
  });

  it('filters to one kind of result', () => {
    const speech = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: false,
      kind: 'stt',
    });
    expect(speech.map((r) => r.data.id)).toEqual(['t1', 't2']);

    const spoken = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: '',
      sortBy: 'newest',
      showStarsOnly: false,
      kind: 'tts',
    });
    expect(spoken.map((r) => r.data.id)).toEqual(['s1']);
  });

  it('combines the kind filter with a search', () => {
    const combined = filterAndSortAudioHistory(history, {
      ...baseOptions,
      searchQuery: 'hello',
      sortBy: 'newest',
      showStarsOnly: false,
      kind: 'tts',
    });
    expect(combined).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const original = [...history];
    filterAndSortAudioHistory(history, { ...baseOptions, searchQuery: '', sortBy: 'oldest', showStarsOnly: false });
    expect(history).toEqual(original);
  });
});
