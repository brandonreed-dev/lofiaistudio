import type { SliceCreator, SliceImplementation } from './starredItems';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

export interface CappedHistorySlice<TItem> {
  history: TItem[];
  addToHistory: (item: TItem) => void;
  clearHistory: () => void;
  removeFromHistory: (id: string) => void;
}

/**
 * Newest-first history list persisted to localStorage and capped at `limit`
 * entries.
 *
 * @param options.getId Extracts the unique id used by `removeFromHistory`
 *   (defaults to reading an `id` property on the item).
 * @param options.revive Optional conversion applied to each entry loaded from
 *   storage (e.g. reviving ISO date strings back into `Date` objects).
 */
export function createCappedHistorySlice<TStore extends object, TItem>(
  options: {
    storageKey: string;
    limit: number;
    getId?: (item: TItem) => string;
    revive?: (raw: TItem) => TItem;
  }
): SliceCreator<TStore, CappedHistorySlice<TItem>> {
  const getId =
    options.getId ?? ((item: TItem) => (item as unknown as { id: string }).id);

  const implementation: SliceImplementation<CappedHistorySlice<TItem>> = (set) => ({
    history: (() => {
      const raw = readJsonStorage<TItem[]>(options.storageKey, []);
      return options.revive ? raw.map(options.revive) : raw;
    })(),

    addToHistory: (item) =>
      set((state) => {
        const history = [item, ...state.history].slice(0, options.limit);
        writeJsonStorage(options.storageKey, history);
        return { history };
      }),

    clearHistory: () => {
      set({ history: [] });
      writeJsonStorage(options.storageKey, []);
    },

    removeFromHistory: (id) =>
      set((state) => {
        const history = state.history.filter((item) => getId(item) !== id);
        writeJsonStorage(options.storageKey, history);
        return { history };
      }),
  });

  return implementation as unknown as SliceCreator<TStore, CappedHistorySlice<TItem>>;
}

/** Revives ISO date strings into `Date` objects for the given fields on load. */
export function reviveDateFields<T extends object>(item: T, fields: (keyof T)[]): T {
  const next = { ...item };
  for (const field of fields) {
    const value = next[field];
    if (typeof value === 'string') {
      next[field] = new Date(value) as T[keyof T];
    }
  }
  return next;
}
