import type { SliceCreator, SliceImplementation } from './starredItems';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

/** Tag assignments per item id, optionally persisted. */
export interface TaggingSlice {
  tags: Record<string, string[]>;
  addTag: (id: string, tag: string) => void;
  removeTag: (id: string, tag: string) => void;
  getTags: (id: string) => string[];
}

/**
 * @param options.normalize Optional normalization applied to new tags
 *   (e.g. `trim().toLowerCase()`). Defaults to trimming whitespace. Applied to
 *   removals too, so lookups match.
 */
export function createTaggingSlice<TStore extends object>(
  options: {
    storageKey?: string;
    normalize?: (tag: string) => string;
  } = {}
): SliceCreator<TStore, TaggingSlice> {
  const normalize = options.normalize ?? ((tag: string) => tag.trim());

  const persist = (tags: Record<string, string[]>) => {
    if (options.storageKey) writeJsonStorage(options.storageKey, tags);
  };

  const implementation: SliceImplementation<TaggingSlice> = (set, get) => ({
    tags: options.storageKey
      ? readJsonStorage<Record<string, string[]>>(options.storageKey, {})
      : {},

    addTag: (id, rawTag) => {
      const tag = normalize(rawTag);
      if (!tag) return;
      set((state) => {
        const existing = state.tags[id] || [];
        if (existing.includes(tag)) return state;
        return { tags: { ...state.tags, [id]: [...existing, tag] } };
      });
      persist(get().tags);
    },

    removeTag: (id, rawTag) => {
      const tag = normalize(rawTag);
      set((state) => {
        const existing = state.tags[id] || [];
        const next = existing.filter((t) => t !== tag);
        if (next.length === 0) {
          const { [id]: _removed, ...rest } = state.tags;
          return { tags: rest };
        }
        return { tags: { ...state.tags, [id]: next } };
      });
      persist(get().tags);
    },

    getTags: (id) => get().tags[id] || [],
  });

  return implementation as unknown as SliceCreator<TStore, TaggingSlice>;
}
