import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Page count for a list, never below one (an empty list is still "page 1 of 1"). */
export function pageCountFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)));
}

/** The rows on one page, clamped so a stale page number renders the last page, not nothing. */
export function pageSlice<T>(items: T[], page: number, pageSize: number): { rows: T[]; page: number } {
  const count = pageCountFor(items.length, pageSize);
  const current = Math.min(Math.max(1, page), count);
  const start = (current - 1) * pageSize;
  return { rows: items.slice(start, start + pageSize), page: current };
}

/**
 * The one pagination control.
 *
 * Used by the Activity log, the Dashboard leaderboard, Models, Skills and Chat's previous
 * conversations, so "10 at a time" means the same thing everywhere. It renders nothing for a
 * single page, which keeps a short list free of dead controls.
 */
export function Pagination({
  page,
  pageCount,
  onPage,
  label = 'Pagination',
  className = '',
}: {
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  label?: string;
  className?: string;
}) {
  if (pageCount <= 1) return null;
  const button =
    'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2 text-[12px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <nav aria-label={label} className={`flex items-center justify-center gap-2 ${className}`}>
      <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft size={12} aria-hidden="true" /> Previous
      </button>
      <span className="text-[11.5px] text-[var(--text-2)]" aria-live="polite">
        Page {page} of {pageCount}
      </span>
      <button type="button" className={button} disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        Next <ChevronRight size={12} aria-hidden="true" />
      </button>
    </nav>
  );
}
