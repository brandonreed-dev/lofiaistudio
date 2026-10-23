import type { RefObject } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/**
 * The search box and the reset action.
 *
 * The search matches a row's **section name**, label, description and keywords, so
 * "storage path", "port" and "11434" all find something (see `matchingRowIds`). It is
 * client-side over a static table, so a keystroke costs no request — and a query that
 * matches nothing is answered with an empty state rather than a blank page.
 *
 * Reset is a **draft** action: it fills the form with the shared defaults and marks the page
 * dirty. Nothing is written until Save, which is what makes "reset" safe to press.
 */
export function SettingsToolbar({
  query,
  onQuery,
  onReset,
  searchRef,
}: {
  query: string;
  onQuery: (query: string) => void;
  onReset: () => void;
  searchRef: RefObject<HTMLInputElement>;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <div className="relative min-w-[240px] flex-1 sm:max-w-[420px]">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]"
        />
        <Input
          ref={searchRef}
          className="pl-8"
          type="search"
          value={query}
          aria-label="Search settings"
          placeholder="Search settings — theme, port, models path, api key…"
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <span className="flex-1" />
      <button
        type="button"
        onClick={onReset}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--red)] transition-colors hover:bg-[rgba(239,68,68,0.12)]"
      >
        <RotateCcw size={14} />
        Reset to defaults
      </button>
    </div>
  );
}
