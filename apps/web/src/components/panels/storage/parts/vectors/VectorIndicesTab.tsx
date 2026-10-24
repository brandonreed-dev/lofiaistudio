import { useState } from 'react';
import { Database, Plus } from 'lucide-react';
import type { VectorCollection, VectorCollectionDraft } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState, formatBytes } from '@/components/ui/feedback';
import {
  useCreateVectorCollection,
  useDeleteVectorCollection,
  useIndexVectorCollection,
  useVectorCollections,
  useVectorEmbeddingModels,
} from '@/lib/queries/vectors';
import { useStorageStore } from '@/stores';
import { formatCount } from '../../storageHelpers';
import { VectorCollectionCard } from './VectorCollectionCard';
import { VectorCreateDialog } from './VectorCreateDialog';

/**
 * The vector indices view: what is indexed, with what, and how much of it.
 *
 * Every figure in the summary row is a sum over the collections' own stored rows, so an install
 * that has never built one reads zeros — the mock's `2.7M vectors across 4 databases` was a
 * fixture, and this is the honest version of that card.
 *
 * The tab is reachable whether or not an embedding-capable runtime is installed: creating is what
 * needs one, and the dialog says so rather than the tab being hidden.
 */
export function VectorIndicesTab() {
  const collections = useVectorCollections();
  const models = useVectorEmbeddingModels();
  const create = useCreateVectorCollection();
  const remove = useDeleteVectorCollection();
  const index = useIndexVectorCollection();
  const dialog = useAppDialog();
  const [creating, setCreating] = useState(false);
  const activeSourceId = useStorageStore((state) => state.activeSourceId);
  const currentPath = useStorageStore((state) => state.currentPath);

  const list = collections.data ?? [];
  const totals = list.reduce(
    (sum, collection) => ({
      chunks: sum.chunks + collection.chunks,
      files: sum.files + collection.filesIndexed,
      bytes: sum.bytes + collection.bytes,
    }),
    { chunks: 0, files: 0, bytes: 0 },
  );

  const createError = create.error instanceof Error ? create.error.message : null;

  const confirmDelete = async (collection: VectorCollection) => {
    const confirmed = await dialog.confirm({
      title: 'Delete collection',
      message: `Delete "${collection.name}" and its ${formatCount(collection.chunks)} stored chunk(s)?\n\nThe files themselves are not touched — only the index.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (confirmed) remove.mutate(collection.id);
  };

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--accent)]">
          <Database size={15} />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[var(--text-0)]">
            {list.length} collection{list.length === 1 ? '' : 's'} · {formatCount(totals.chunks)} chunks ·{' '}
            {formatCount(totals.files)} files
          </p>
          <p className="text-[11.5px] text-[var(--text-3)]">
            {totals.bytes > 0 ? `${formatBytes(totals.bytes)} stored on disk` : 'Nothing indexed yet'}
            {models.data && models.data.length === 0 ? ' · no embedding-capable runtime is installed' : ''}
          </p>
        </div>
        <button
          type="button"
          className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:brightness-110"
          onClick={() => setCreating(true)}
        >
          <Plus size={14} />
          New index
        </button>
      </div>

      {collections.isLoading ? (
        <LoadingState />
      ) : collections.error ? (
        <ErrorState
          title="Could not read the vector index"
          message={collections.error instanceof Error ? collections.error.message : 'The server did not answer.'}
          onRetry={() => void collections.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          title="No vector indices yet"
          subtitle="An index turns a folder of text or JSON into embeddings you can search. Only text and JSON files are read; the files themselves are never changed."
          action={
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white"
              onClick={() => setCreating(true)}
            >
              <Plus size={14} />
              New index
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3">
          {list.map((collection) => (
            <VectorCollectionCard
              key={collection.id}
              collection={collection}
              onDelete={(entry) => void confirmDelete(entry)}
            />
          ))}
        </div>
      )}

      <VectorCreateDialog
        open={creating}
        onOpenChange={setCreating}
        models={models.data ?? []}
        defaultSourceId={activeSourceId ?? 'lofiaistudio'}
        defaultPath={currentPath}
        pending={create.isPending}
        error={createError}
        onCreate={(draft: VectorCollectionDraft) => {
          create.mutate(draft, {
            onSuccess: (collection) => {
              setCreating(false);
              // Building is the point of creating one, so the run starts straight away; the
              // collection's own `status` is what the panel then watches.
              index.mutate({ id: collection.id });
            },
          });
        }}
      />

      {dialog.dialog}
    </div>
  );
}
