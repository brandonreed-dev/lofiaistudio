import { cn } from '@/lib/utils';
import { CATEGORY_PILLS, categoryCounts } from '../integrationCatalog';
import type { IntegrationCategory, IntegrationRow } from '../types';

/**
 * The category pills.
 *
 * Every count is real (`categoryCounts`), so a pill reading `0` means the source
 * has nothing in it — which is information, not a placeholder.
 */
export function IntegrationCategoryPills({
  rows,
  category,
  onSelect,
}: {
  rows: IntegrationRow[];
  category: IntegrationCategory;
  onSelect: (category: IntegrationCategory) => void;
}) {
  const counts = categoryCounts(rows);
  return (
    <div role="group" aria-label="Integration categories" className="mb-4 flex flex-wrap gap-2">
      {CATEGORY_PILLS.map((pill) => {
        const active = category === pill.id;
        return (
          <button
            key={pill.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(pill.id)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
              active
                ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                : 'border-[var(--border-c)] bg-[var(--bg-1)] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--text-0)]',
            )}
          >
            {pill.label}
            <span
              className={cn(
                'rounded-full px-1.5 py-px text-[11px]',
                active ? 'bg-white/20 text-white' : 'bg-[var(--bg-3)] text-[var(--text-3)]',
              )}
            >
              {counts[pill.id]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
