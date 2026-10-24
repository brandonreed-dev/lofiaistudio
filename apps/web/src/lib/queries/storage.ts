import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  StorageDirectoryResponse,
  StorageFileInfo,
  StorageSource,
  StorageSourceStats,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { uploadToStorage } from '@/lib/services/storageUpload';

/**
 * The Storage panel's server state.
 *
 * The panel used to keep all of this in its zustand store with hand-rolled
 * `isLoading*`/`*Error` fields and a manual `loadDirectory` call after every
 * delete — which is exactly the shape the panel pattern moved to react-query
 * (`docs/panel-refactor-pattern.md`). Here the listing is a keyed read, so
 * switching source or folder is a new key rather than a manual fetch, and a write
 * refreshes every directory by invalidation.
 *
 * `storageKeys.sources` is unchanged: the Dashboard's Resources card reads the
 * same key (`useStorageSources`), so the two surfaces share one cache entry.
 */

export const storageKeys = {
  sources: ['storage-sources'] as const,
  stats: ['storage-stats'] as const,
  directory: (sourceId: string, path: string) => ['storage-directory', sourceId, path] as const,
  content: (path: string) => ['storage-content', path] as const,
};

/** Every directory query. What a delete or an upload invalidates. */
const DIRECTORY_PREFIX = ['storage-directory'] as const;

/** The Storage panel's configured output sources. */
export function useStorageSources() {
  return useQuery({
    queryKey: storageKeys.sources,
    queryFn: () => api<StorageSource[]>('/api/storage/sources'),
  });
}

/**
 * Per-source totals (files, directories, bytes).
 *
 * The server walks each source with a bound and reports `truncated`, because a
 * directory that has collected tens of thousands of renders must not turn one
 * request into a stall — and a total that silently stopped counting would be
 * indistinguishable from a small folder.
 */
export function useStorageStats() {
  return useQuery({
    queryKey: storageKeys.stats,
    queryFn: () => api<StorageSourceStats[]>('/api/storage/stats'),
  });
}

/**
 * One directory's entries.
 *
 * Keyed on `(sourceId, path)`, so navigating back to a folder you have already
 * visited is instant, and a write invalidates the whole prefix rather than the
 * one key the panel happens to be showing.
 */
export function useStorageDirectory(sourceId: string | null, path: string) {
  return useQuery({
    queryKey: storageKeys.directory(sourceId ?? '', path),
    queryFn: () => {
      const query = path ? `?path=${encodeURIComponent(path)}` : '';
      return api<StorageDirectoryResponse>(`/api/storage/list/${encodeURIComponent(sourceId!)}${query}`);
    },
    enabled: Boolean(sourceId),
  });
}

/**
 * A text or JSON file's contents, for the preview.
 *
 * Only enabled for the two categories the route can answer for: a non-textual
 * file is never fetched, because `GET /api/storage/read` would read a binary as
 * UTF-8 and hand back mojibake. Those preview from their media URL instead.
 */
export function useStorageFileContent(file: StorageFileInfo | null) {
  const readable = file?.type === 'file' && (file.mimeCategory === 'json' || file.mimeCategory === 'text');

  return useQuery({
    queryKey: storageKeys.content(file?.path ?? ''),
    queryFn: () => api<{ content: unknown }>(`/api/storage/read?path=${encodeURIComponent(file!.path)}`),
    enabled: readable,
    retry: false,
  });
}

/** Delete one or more files, then refresh every directory listing. */
export function useDeleteStorageFiles() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (files: StorageFileInfo[]) => {
      await Promise.all(
        files.map((file) =>
          api<boolean>(`/api/storage/delete?path=${encodeURIComponent(file.path)}`, { method: 'DELETE' }),
        ),
      );
      return files.length;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DIRECTORY_PREFIX });
      void queryClient.invalidateQueries({ queryKey: storageKeys.stats });
    },
  });
}

export interface UploadStorageResult {
  /** File names the server accepted. */
  uploaded: string[];
  /** File names it refused, so the panel can say "2 of 3 uploaded" rather than claim success. */
  failed: string[];
}

/**
 * Upload files into a source (and an optional sub-directory).
 *
 * One request per file, because the route takes a single multipart `file` field;
 * a failure on one file does not abandon the rest, and the result reports both
 * halves so the caller can be honest about what landed.
 */
export function useUploadStorageFiles() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (options: { sourceId: string; files: File[]; subPath: string }): Promise<UploadStorageResult> => {
      const uploaded: string[] = [];
      const failed: string[] = [];

      for (const file of options.files) {
        try {
          const result = await uploadToStorage({
            sourceId: options.sourceId,
            file,
            filename: file.name,
            subPath: options.subPath,
          });
          uploaded.push(result.name);
        } catch {
          failed.push(file.name);
        }
      }

      return { uploaded, failed };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: DIRECTORY_PREFIX });
      void queryClient.invalidateQueries({ queryKey: storageKeys.stats });
    },
  });
}
