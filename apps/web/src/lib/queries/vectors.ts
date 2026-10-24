import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  VectorCollection,
  VectorCollectionDraft,
  VectorEmbeddingModel,
  VectorFileState,
  VectorSearchResult,
} from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * The vector index's server state.
 *
 * The collections read **polls while a run is in flight** — an indexing run is started by a
 * route that answers 202, so the collection's own `status` is the only honest progress signal
 * and polling is what makes the panel's counts move. When nothing is indexing it does not poll
 * at all, so an idle panel makes no requests.
 */

export const vectorKeys = {
  collections: ['vector-collections'] as const,
  models: ['vector-models'] as const,
  files: (sourceId: string, path: string) => ['vector-files', sourceId, path] as const,
};

/** How often to re-read while a run is in flight. The run writes its own status. */
const INDEXING_POLL_MS = 1500;

export function useVectorCollections() {
  return useQuery({
    queryKey: vectorKeys.collections,
    queryFn: () => api<VectorCollection[]>('/api/vectors/collections'),
    refetchInterval: (query) =>
      (query.state.data ?? []).some((collection) => collection.status === 'indexing') ? INDEXING_POLL_MS : false,
  });
}

/**
 * The installed models that can produce embeddings.
 *
 * Derived by the server from which adapters implement the capability, so an install with none
 * gets an empty list and the tab says so rather than offering a picker that cannot work.
 */
export function useVectorEmbeddingModels() {
  return useQuery({
    queryKey: vectorKeys.models,
    queryFn: () => api<VectorEmbeddingModel[]>('/api/vectors/models'),
  });
}

/**
 * Which files in one folder are indexed, and whether the copy on disk still matches.
 *
 * Read for the folder the panel is showing, so a card can carry a real "Indexed" or "Stale"
 * chip instead of a decorative one.
 */
export function useVectorFileStates(sourceId: string | null, path: string) {
  return useQuery({
    queryKey: vectorKeys.files(sourceId ?? '', path),
    queryFn: () =>
      api<VectorFileState[]>(
        `/api/vectors/files?sourceId=${encodeURIComponent(sourceId ?? '')}&path=${encodeURIComponent(path)}`,
      ),
    enabled: Boolean(sourceId),
  });
}

function useInvalidateVectors() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: vectorKeys.collections });
    void queryClient.invalidateQueries({ queryKey: ['vector-files'] });
  };
}

export function useCreateVectorCollection() {
  const invalidate = useInvalidateVectors();
  return useMutation({
    mutationFn: (draft: VectorCollectionDraft) =>
      api<VectorCollection>('/api/vectors/collections', { method: 'POST', body: JSON.stringify(draft) }),
    onSuccess: invalidate,
  });
}

export function useDeleteVectorCollection() {
  const invalidate = useInvalidateVectors();
  return useMutation({
    mutationFn: (id: string) =>
      api<boolean>(`/api/vectors/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}

/**
 * Start an indexing run.
 *
 * The route answers **202** with the collection as it stands, so this seeds the cache with that
 * row — which is what makes the "indexing" chip appear immediately and the poll take over.
 */
export function useIndexVectorCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (options: { id: string; relativePath?: string }) =>
      api<VectorCollection>(`/api/vectors/collections/${encodeURIComponent(options.id)}/index`, {
        method: 'POST',
        body: JSON.stringify(options.relativePath ? { relativePath: options.relativePath } : {}),
      }),
    onSuccess: (collection) => {
      // Adopt the row the route answered with — it is the run's own first state — and leave the
      // poll to follow it. Invalidating here would immediately overwrite that row with a fetch
      // that may have raced the run's first write.
      queryClient.setQueryData<VectorCollection[]>(vectorKeys.collections, (current = []) =>
        current.map((entry) => (entry.id === collection.id ? collection : entry)),
      );
      void queryClient.invalidateQueries({ queryKey: ['vector-files'] });
    },
  });
}

/** Search a collection. Not cached: a query's answer is about the moment it was asked. */
export function useVectorSearch() {
  return useMutation({
    mutationFn: (options: { id: string; query: string; k?: number }) =>
      api<VectorSearchResult>(`/api/vectors/collections/${encodeURIComponent(options.id)}/query`, {
        method: 'POST',
        body: JSON.stringify({ query: options.query, k: options.k }),
      }),
  });
}
