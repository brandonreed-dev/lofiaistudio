import { useState } from 'react';
import { Database, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { VectorCollection, VectorSearchResult } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { useIndexVectorCollection, useVectorSearch } from '@/lib/queries/vectors';
import { VECTOR_METRIC_META } from '../../storageCatalog';
import { formatCount } from '../../storageHelpers';

const BUTTON =
  'inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-2)] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * One collection, with the figures the rows actually hold.
 *
 * Every number here is a count from `vector_chunks` — chunks, files, bytes on disk — and the
 * model, metric, dimensions and chunking are the collection's own stored settings. Nothing is
 * estimated: a collection that has never been built reads `0`, not a plausible-looking total.
 *
 * The query playground is inline rather than a dialog because a search's result is only
 * meaningful next to the collection it came from (its metric, its dimensions), and it states what
 * the search cost — a brute-force scan of every chunk.
 */
export function VectorCollectionCard({
  collection,
  onDelete,
}: {
  collection: VectorCollection;
  onDelete: (collection: VectorCollection) => void;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<VectorSearchResult | null>(null);
  const [showQuery, setShowQuery] = useState(false);
  const index = useIndexVectorCollection();
  const search = useVectorSearch();
  const metric = VECTOR_METRIC_META[collection.metric];
  const searchError = search.error instanceof Error ? search.error.message : null;

  return (
    <article className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3.5">
      <header className="flex items-start gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--accent)]">
          <Database size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13.5px] font-semibold text-[var(--text-0)]" title={collection.name}>
            {collection.name}
          </h3>
          <p
            className="truncate text-[11.5px] text-[var(--text-2)]"
            title={`${collection.sourceId}/${collection.path}`}
          >
            {collection.sourceId} · {collection.path || '/'}
          </p>
        </div>
        <StatusChip status={collection.status} />
      </header>

      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--bg-2)] px-2.5 py-2 text-center">
        <Figure label="Chunks" value={formatCount(collection.chunks)} />
        <Figure label="Files" value={formatCount(collection.filesIndexed)} />
        <Figure label="Dimensions" value={collection.dimensions === 0 ? '—' : String(collection.dimensions)} />
      </dl>

      <p className="text-[11.5px] leading-relaxed text-[var(--text-2)]">
        {collection.modelId} · {metric.label}
        <br />
        {formatCount(collection.chunkChars)} chars per chunk, {formatCount(collection.chunkOverlap)} overlap ·{' '}
        {collection.bytes > 0 ? `${formatBytes(collection.bytes)} on disk` : 'nothing stored yet'}
        {collection.lastIndexedAt ? ` · last built ${new Date(collection.lastIndexedAt).toLocaleString()}` : ''}
      </p>

      {collection.lastError && (
        <p className="rounded-lg border border-[var(--red)]/40 bg-[var(--red)]/10 px-2.5 py-1.5 text-[11.5px] text-[var(--red)]">
          {collection.lastError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className={BUTTON}
          disabled={collection.status === 'indexing'}
          onClick={() => index.mutate({ id: collection.id })}
          title="Read this folder, embed the text and store the vectors"
        >
          <RefreshCw size={12} className={collection.status === 'indexing' ? 'animate-spin' : undefined} />
          {collection.chunks > 0 ? 'Re-index' : 'Build index'}
        </button>
        <button
          type="button"
          className={BUTTON}
          onClick={() => setShowQuery((open) => !open)}
          aria-expanded={showQuery}
          disabled={collection.chunks === 0}
          title={collection.chunks === 0 ? 'Build the index first' : 'Search this collection'}
        >
          <Search size={12} />
          Query
        </button>
        <button
          type="button"
          className={`${BUTTON} ml-auto text-[var(--red)]`}
          onClick={() => onDelete(collection)}
          aria-label={`Delete ${collection.name}`}
          title="Delete the collection and its vectors"
        >
          <Trash2 size={12} />
        </button>
      </div>

      {showQuery && (
        <div className="flex flex-col gap-2 border-t border-[var(--border-c)] pt-2.5">
          <form
            className="flex gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) search.mutate({ id: collection.id, query, k: 5 }, { onSuccess: setResult });
            }}
          >
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={`Search ${collection.name}`}
              placeholder="Search this collection…"
            />
            <button type="submit" className={BUTTON} disabled={search.isPending || !query.trim()}>
              {search.isPending ? 'Searching…' : 'Search'}
            </button>
          </form>

          {searchError && <p className="text-[11.5px] text-[var(--red)]">{searchError}</p>}

          {result && (
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] text-[var(--text-3)]">
                {result.hits.length} of {formatCount(result.scanned)} chunks scanned in {result.tookMs} ms ·{' '}
                {VECTOR_METRIC_META[result.metric].label}
                {VECTOR_METRIC_META[result.metric].direction === 'closer'
                  ? ' (smaller is closer)'
                  : ' (larger is more alike)'}
              </p>
              {result.hits.length === 0 && <p className="text-[11.5px] text-[var(--text-2)]">Nothing matched.</p>}
              {result.hits.map((hit) => (
                <div
                  key={`${hit.relativePath}-${hit.chunkIndex}`}
                  className="rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2"
                >
                  <div className="flex items-baseline gap-2">
                    <span
                      className="truncate text-[11.5px] font-semibold text-[var(--text-1)]"
                      title={hit.relativePath}
                    >
                      {hit.relativePath}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-[var(--text-2)]">
                      {hit.score.toFixed(4)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-3 text-[11.5px] leading-snug text-[var(--text-2)]">{hit.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10.5px] uppercase tracking-[0.05em] text-[var(--text-3)]">{label}</dt>
      <dd className="text-[14px] font-bold text-[var(--text-0)]">{value}</dd>
    </div>
  );
}

/** The run's own state, so "indexing" is a fact rather than a spinner over a promise. */
function StatusChip({ status }: { status: VectorCollection['status'] }) {
  const tone =
    status === 'idle'
      ? 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]'
      : status === 'indexing'
        ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
        : 'border-[var(--red)] bg-[var(--red)]/10 text-[var(--red)]';
  return (
    <span className={`shrink-0 rounded-full border px-2 py-px text-[10.5px] font-semibold ${tone}`}>{status}</span>
  );
}
