import type { ActivityFacetKey, ActivityFacets, ActivityFilters } from '../types';

/** A checkbox group with a real count, including “Unknown” where it applies. */
/**
 * The facet rail: one checkbox group per facet, each with a real count.
 *
 * **No Project group.** The project is the Studio-wide scope and lives in the panel's picker; a facet
 * that only appeared once events carried attribution would be a second, conditional project filter
 * beside the real one (`docs/refactor/15-projects-sprint.md`, Phase 5).
 */
export function ActivityFacets({
  facets,
  filters,
  onToggle,
  onClear,
  hasFilters,
}: {
  facets: ActivityFacets;
  filters: ActivityFilters;
  onToggle: (facet: ActivityFacetKey, value: string) => void;
  onClear: () => void;
  hasFilters: boolean;
}) {
  const allGroups: Array<{ key: ActivityFacetKey; title: string; options: ActivityFacets['types'] }> = [
    { key: 'types', title: 'Type', options: facets.types },
    { key: 'statuses', title: 'Status', options: facets.statuses },
    { key: 'models', title: 'Model', options: facets.models },
    { key: 'entities', title: 'Entity', options: facets.entities },
    { key: 'environments', title: 'Environment', options: facets.environments },
  ];
  const groups = allGroups.filter((group) => group.options.length > 0);

  const untagged = facets.environments.length === 0;

  return (
    <aside
      className="min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-3"
      aria-label="Activity filters"
    >
      {groups.map((group) => (
        <fieldset key={group.key} className="mb-3 last:mb-0">
          <legend className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">
            {group.title}
          </legend>
          <div className="max-h-[220px] space-y-0.5 overflow-auto pr-1">
            {group.options.map((option) => (
              <label
                key={option.value}
                className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[12.5px] hover:bg-[var(--bg-2)]"
              >
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={filters[group.key].includes(option.value)}
                  onChange={() => onToggle(group.key, option.value)}
                />
                {option.color && (
                  <i
                    className="h-2 w-2 shrink-0 rounded-sm"
                    style={{ backgroundColor: option.color }}
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1 truncate" title={option.label}>
                  {option.label}
                </span>
                <span className="text-[11px] tabular-nums text-[var(--text-3)]">{option.count}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {untagged && (
        <p className="mb-2 text-[11px] leading-snug text-[var(--text-3)]">
          No event carries a project or environment tag yet.
        </p>
      )}

      {hasFilters && (
        <button
          type="button"
          onClick={onClear}
          className="cursor-pointer text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          Clear all filters
        </button>
      )}
    </aside>
  );
}
