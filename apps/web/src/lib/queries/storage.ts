import { useQuery } from '@tanstack/react-query';
import type { StorageSource } from '@/stores/storageStore';
import { api } from '@/lib/api';

/**
 * The Storage panel's configured output sources.
 *
 * The Dashboard only needs to know how many exist, not their contents; scanning
 * a source is the Storage panel's job, so this stays a cheap list request.
 */
export const storageKeys = {
  sources: ['storage-sources'] as const,
};

export function useStorageSources() {
  return useQuery({
    queryKey: storageKeys.sources,
    queryFn: () => api<StorageSource[]>('/api/storage/sources'),
  });
}
