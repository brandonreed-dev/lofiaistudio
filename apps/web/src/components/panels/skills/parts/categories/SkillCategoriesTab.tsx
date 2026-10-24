import type { SkillEntry } from '../../types';
import { SkillCategoryChip } from '../shared/SkillBadges';
import { formatCount } from '@/lib/formatMetrics';

/**
 * The categories tab.
 *
 * Categories are not a stored entity — a category exists because a skill uses it — so this tab is a
 * **grouping over the real rows**, with a real count and the real runs recorded in the window. The
 * mock's "New category" button is absent: there is nothing to create, and a button that made an
 * empty category would be a setting with no effect.
 */
export function SkillCategoriesTab({
  entries,
  onSelectCategory,
}: {
  entries: SkillEntry[];
  onSelectCategory: (category: string) => void;
}) {
  const groups = new Map<string, { count: number; runs: number; names: string[] }>();
  for (const entry of entries) {
    const category = entry.skill.category || 'Uncategorised';
    const group = groups.get(category) ?? { count: 0, runs: 0, names: [] };
    group.count += 1;
    group.runs += entry.stats.runs;
    if (group.names.length < 3) group.names.push(entry.skill.name);
    groups.set(category, group);
  }

  const sorted = [...groups].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));

  if (sorted.length === 0) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-8 text-center text-[var(--text-2)]">
        No skills installed yet.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3.5">
      {sorted.map(([category, group]) => (
        <div
          key={category}
          className="flex flex-col gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4"
        >
          <div className="flex items-center gap-2.5">
            <SkillCategoryChip category={category} />
            <span className="ml-auto text-[22px] font-bold tabular-nums text-[var(--text-1)]">{group.count}</span>
          </div>
          <div className="line-clamp-2 text-[12.5px] text-[var(--text-2)]">
            {group.names.join(', ')}
            {group.count > group.names.length ? ` +${group.count - group.names.length} more` : ''}
          </div>
          <div className="flex items-center">
            <span className="text-[12px] text-[var(--text-2)]">
              {formatCount(group.runs)} run{group.runs === 1 ? '' : 's'} this week
            </span>
            <button
              type="button"
              onClick={() => onSelectCategory(category)}
              className="ml-auto cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-1 text-xs font-semibold"
            >
              View skills →
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
