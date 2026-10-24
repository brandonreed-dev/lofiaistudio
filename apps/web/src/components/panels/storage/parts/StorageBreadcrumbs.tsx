import { ArrowUp, ChevronRight, Home } from 'lucide-react';
import { useStorageStore } from '@/stores';
import { breadcrumbsFor, formatCount } from '../storageHelpers';
import type { FolderStats } from '../types';

/**
 * Where you are: Home, Up, the source name, then one crumb per segment.
 *
 * Every crumb is a button that sets the browse path, which the directory query is
 * keyed on — so this is the panel's primary navigation and it has to be reachable by
 * keyboard, which is why each segment is its own control rather than a breadcrumb
 * `<a>` with no handler.
 *
 * The right-hand figure is the folder's real total from the listing, and says when a
 * filter is hiding part of it.
 */
export function StorageBreadcrumbs({
  sourceLabel,
  stats,
  shown,
  narrowed,
}: {
  sourceLabel: string;
  stats: FolderStats;
  /** How many entries the filter is showing, out of `stats`. */
  shown: number;
  narrowed: boolean;
}) {
  const currentPath = useStorageStore((state) => state.currentPath);
  const setPath = useStorageStore((state) => state.setPath);
  const navigateUp = useStorageStore((state) => state.navigateUp);
  const activeSourceId = useStorageStore((state) => state.activeSourceId);
  const crumbs = breadcrumbsFor(currentPath);

  const total = stats.files + stats.directories;

  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-2 text-[13px]">
      <button
        type="button"
        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        onClick={() => activeSourceId && setPath('')}
        aria-label={`Go to the root of ${sourceLabel}`}
        title="Source root"
      >
        <Home size={12} />
      </button>
      {currentPath && (
        <button
          type="button"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          onClick={navigateUp}
          aria-label="Up one level"
          title="Up one level"
        >
          <ArrowUp size={12} />
        </button>
      )}
      <ChevronRight size={12} className="text-[var(--text-3)]" aria-hidden />
      <span className="font-medium text-[var(--text-2)]">{sourceLabel}</span>
      {crumbs.map((crumb) => (
        <span key={crumb.path} className="flex items-center gap-1.5">
          <ChevronRight size={10} className="text-[var(--text-3)]" aria-hidden />
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-[13px] text-[var(--accent)] transition-colors hover:underline"
            onClick={() => setPath(crumb.path)}
          >
            {crumb.label}
          </button>
        </span>
      ))}
      <span className="ml-auto text-[11.5px] text-[var(--text-3)]">
        {formatCount(total)} item{total === 1 ? '' : 's'}
        {narrowed && ` · showing ${formatCount(shown)}`}
      </span>
    </div>
  );
}
