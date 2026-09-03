import { useCallback, useEffect, useState } from 'react';

/** Generic local-storage-backed state hook. */
export function useLocalStorageState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }, [key, value]);

  return [value, setValue] as const;
}

/**
 * @deprecated Legacy star tracking. Prefer the starring slice on the relevant
 * store (`createStarredSlice` in `@/stores/shared`) for new code.
 */
export function useStarredIds(prefix: string) {
  const [starredIds, setStarredIds] = useLocalStorageState<string[]>(`localai-${prefix}-starredIds`, []);
  const toggle = useCallback((id: string) => {
    setStarredIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      return next;
    });
  }, [setStarredIds]);
  const isStarred = useCallback((id: string) => starredIds.includes(id), [starredIds]);
  return { starredIds, toggle, isStarred };
}

/**
 * @deprecated Legacy tag tracking. Prefer the tagging slice on the relevant
 * store (`createTaggingSlice` in `@/stores/shared`) for new code.
 */
export function useItemTags(prefix: string) {
  const [tagsByItem, setTagsByItem] = useLocalStorageState<Record<string, string[]>>(`localai-${prefix}-tags`, {});
  const addTag = useCallback((itemId: string, tag: string) => {
    setTagsByItem((prev) => {
      const existing = prev[itemId] || [];
      if (existing.includes(tag)) return prev;
      return { ...prev, [itemId]: [...existing, tag] };
    });
  }, [setTagsByItem]);
  const removeTag = useCallback((itemId: string, tag: string) => {
    setTagsByItem((prev) => {
      const existing = prev[itemId] || [];
      const next = existing.filter((t) => t !== tag);
      return { ...prev, [itemId]: next };
    });
  }, [setTagsByItem]);
  const getTags = useCallback((itemId: string) => tagsByItem[itemId] || [], [tagsByItem]);
  return { tagsByItem, addTag, removeTag, getTags };
}
