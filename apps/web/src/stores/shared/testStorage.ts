import { vi } from 'vitest';

/**
 * Installs a deterministic in-memory `localStorage` for tests. Must be called
 * at module top-level *before* any store is created, since slices read
 * persisted state at store-initialization time.
 */
export function installMemoryStorage(): void {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  });
}
