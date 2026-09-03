import type { StateCreator } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';

/** Standard creator signature for a slice of a plain (non-middleware) store. */
export type SliceCreator<TStore extends object, TSlice> = StateCreator<
  TStore,
  [],
  [],
  TSlice
>;

/**
 * Signature used inside slice factories: `set`/`get` are scoped to the slice
 * (they only touch the slice's own fields), which keeps factory bodies fully
 * typed without generics leaking into every action.
 */
export type SliceImplementation<TSlice> = (
  set: (partial: Partial<TSlice> | ((state: TSlice) => Partial<TSlice>)) => void,
  get: () => TSlice
) => TSlice;

/** Star/favorite tracking over a set of item ids, optionally persisted. */
export interface StarredSlice {
  starredIds: Set<string>;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
}

export function createStarredSlice<TStore extends object>(
  options: { storageKey?: string } = {}
): SliceCreator<TStore, StarredSlice> {
  const implementation: SliceImplementation<StarredSlice> = (set, get) => ({
    starredIds: options.storageKey
      ? new Set(readJsonStorage<string[]>(options.storageKey, []))
      : new Set<string>(),

    toggleStar: (id) =>
      set((state) => {
        const starredIds = new Set(state.starredIds);
        if (starredIds.has(id)) starredIds.delete(id);
        else starredIds.add(id);
        if (options.storageKey) writeJsonStorage(options.storageKey, [...starredIds]);
        return { starredIds };
      }),

    isStarred: (id) => get().starredIds.has(id),
  });

  return implementation as unknown as SliceCreator<TStore, StarredSlice>;
}
