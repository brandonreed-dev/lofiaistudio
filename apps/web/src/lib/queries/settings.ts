import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppSettings, StoragePathsInfo } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * The Studio's settings record and the resolved on-disk locations.
 *
 * Server state, so it lives in the query cache rather than Zustand — the same move
 * `lib/queries/runtimes.ts` made. The store this replaced held `settings`,
 * `storagePaths`, `isLoading`, `error` and three hand-written fetchers, and it
 * toggled `isLoading` on *every* save, so the panel's own Save button had to be
 * tracked with a second flag anyway.
 *
 * `storage-paths` is a **separate read** from `settings` because it is reported, not
 * stored: the store file cannot describe the directory it lives in, so the server
 * resolves both roots from its environment. See `docs/settings.md`.
 */

export const settingsKeys = {
  settings: ['settings'] as const,
  storagePaths: ['settings', 'storage-paths'] as const,
};

/** The stored settings record. */
export function useSettings() {
  return useQuery({
    queryKey: settingsKeys.settings,
    queryFn: () => api<AppSettings>('/api/settings'),
  });
}

/**
 * Where the Studio keeps things on disk (read-only).
 *
 * Deliberately does not gate the panel: a failure here hides one section rather
 * than blanking the page, which is why it is not folded into the settings read.
 */
export function useStoragePaths() {
  return useQuery({
    queryKey: settingsKeys.storagePaths,
    queryFn: () => api<StoragePathsInfo>('/api/settings/storage-paths'),
  });
}

/**
 * Save a settings patch.
 *
 * `PUT /api/settings` **merges** (`{ ...current, ...patch }`), so the caller sends
 * only the fields it owns and only the ones that changed — a full-body write would
 * clobber `outputDir` and the collection-owned cloud rows. The server validates the
 * patch and answers a 400 with a readable message, which the caller surfaces.
 *
 * The response is the merged record, so it seeds the cache directly; the resolved
 * models root moves with `modelsDir`, so the storage-paths read is invalidated.
 */
export function useUpdateSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) =>
      api<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
    onSuccess: (settings) => {
      queryClient.setQueryData(settingsKeys.settings, settings);
      void queryClient.invalidateQueries({ queryKey: settingsKeys.storagePaths });
    },
  });
}
