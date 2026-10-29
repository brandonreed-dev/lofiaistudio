import type { RefObject } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TONE_CLASS, TONE_COLOUR } from '../socialsCatalog';
import type { SocialsKpi } from '../types';

/**
 * The measured figures.
 *
 * Each card carries a **caption explaining what it covers**, because that is the
 * difference between a figure and a claim: "Audience 12.4k" means nothing until it says
 * *reported by 1 of 3 accounts*.
 *
 * A bar is drawn **only** where the figure has a real denominator (`share` is present).
 * "Audience" has none — the sum has no total to divide by — so it is a number with a
 * caption rather than a bar filled to an invented percentage.
 */
export function SocialsKpiRow({ kpis }: { kpis: SocialsKpi[] }) {
  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      {kpis.map((kpi) => (
        <div
          key={kpi.id}
          data-kpi={kpi.id}
          className="min-w-0 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3"
          style={{ borderTop: `3px solid ${TONE_COLOUR[kpi.tone]}` }}
        >
          <div className="text-xs text-[var(--text-2)]">{kpi.label}</div>
          <div className="mt-0.5 text-[20px] font-bold tracking-[-0.02em]">{kpi.value}</div>
          {kpi.caption && <div className="mt-0.5 text-[11.5px] text-[var(--text-3)]">{kpi.caption}</div>}
          {typeof kpi.share === 'number' && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-3)]" aria-hidden="true">
              <div
                className={cn('h-full rounded-full transition-[width] duration-500', TONE_CLASS[kpi.tone].bar)}
                style={{ width: `${Math.round(Math.max(0, Math.min(1, kpi.share)) * 100)}%` }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The toolbar: search, platform chips, and a real count.
 *
 * The chips show the count of accounts *per platform present*, not one per platform in the
 * catalogue — a chip that can only ever filter to nothing is a dead end
 * (`docs/jobs.md` makes the same call about a job filter).
 */
export function SocialsFilterBar({
  inputRef,
  search,
  onSearch,
  platform,
  onPlatform,
  options,
  total,
}: {
  inputRef: RefObject<HTMLInputElement>;
  search: string;
  onSearch: (value: string) => void;
  /** The active platform; absent on a tab with no platform axis (the queue). */
  platform?: string;
  onPlatform?: (value: string) => void;
  options: { value: string; label: string; count: number }[];
  /** The unfiltered count, so "3 of 5" can be stated. */
  total: number;
}) {
  const showPlatforms = platform !== undefined && onPlatform !== undefined;
  const shown = options[0]?.count ?? 0;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2.5">
      <label className="flex w-[280px] max-w-full items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 focus-within:border-[var(--accent)]">
        <Search size={14} className="shrink-0 text-[var(--text-3)]" />
        <input
          ref={inputRef}
          aria-label="Filter"
          className="w-full bg-transparent text-[13px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
          placeholder="Filter…"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
        <kbd className="rounded border border-[var(--border-c)] px-1.5 font-mono text-[11px] text-[var(--text-3)]">
          /
        </kbd>
      </label>

      {showPlatforms && (
        <div role="group" aria-label="Filter by platform" className="flex flex-wrap items-center gap-1.5">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={platform === option.value}
              onClick={() => onPlatform(option.value)}
              className={cn(
                'cursor-pointer rounded-full border px-2.5 py-1 text-[12px] transition-colors',
                platform === option.value
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                  : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)] hover:text-[var(--text-0)]',
              )}
            >
              {option.label}
              <span className="ml-1.5 text-[11px] opacity-70">{option.count}</span>
            </button>
          ))}
        </div>
      )}

      <span className="flex-1" />

      <span className="text-[12.5px] text-[var(--text-3)]">
        {shown === total ? `${total} shown` : `${shown} of ${total}`}
      </span>
    </div>
  );
}
