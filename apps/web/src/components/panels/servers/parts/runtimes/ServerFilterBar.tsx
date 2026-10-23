import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input, Select } from '@/components/ui/input';
import { chip } from '../shared/buttons';
import type { ServerFilters } from '../../types';

/**
 * Search, status and kind.
 *
 * The status chips carry **real counts** from `serverStatusCounts`, so a chip can never
 * disagree with the grid under it. The search box is the one the `/` hotkey focuses, so the
 * ref is passed down rather than owned here.
 */
export function ServerFilterBar({
  filters,
  counts,
  onFilters,
  onReset,
  searchRef,
}: {
  filters: ServerFilters;
  counts: Record<'all' | 'online' | 'offline' | 'attention', number>;
  onFilters: (patch: Partial<ServerFilters>) => void;
  onReset: () => void;
  searchRef: React.RefObject<HTMLInputElement>;
}) {
  const statuses: { id: ServerFilters['status']; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'online', label: 'Online', count: counts.online },
    { id: 'offline', label: 'Offline', count: counts.offline },
    { id: 'attention', label: 'Needs attention', count: counts.attention },
  ];

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {statuses.map((status) => (
          <button
            key={status.id}
            type="button"
            aria-pressed={filters.status === status.id}
            onClick={() => onFilters({ status: status.id })}
            className={cn(
              chip,
              'cursor-pointer hover:border-[var(--accent)] hover:text-[var(--text-0)]',
              filters.status === status.id && 'border-[var(--accent)] bg-[var(--accent)] text-white',
            )}
          >
            {status.label}
            <span className={filters.status === status.id ? 'text-white/80' : 'text-[var(--text-3)]'}>
              {status.count}
            </span>
          </button>
        ))}
      </div>

      <Select
        aria-label="Filter by kind"
        value={filters.kind}
        onChange={(event) => onFilters({ kind: event.target.value as ServerFilters['kind'] })}
        className="h-8 w-auto"
      >
        <option value="all">All kinds</option>
        <option value="built-in">Built-in</option>
        <option value="external">External</option>
      </Select>

      <span className="flex-1" />

      <label className="flex h-8 w-[220px] items-center gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 focus-within:border-[var(--accent)]">
        <Search size={14} className="shrink-0 text-[var(--text-3)]" aria-hidden="true" />
        <span className="sr-only">Filter servers</span>
        <Input
          ref={searchRef}
          value={filters.search}
          onChange={(event) => onFilters({ search: event.target.value })}
          placeholder="Filter servers…  /"
          className="h-6 border-0 bg-transparent p-0 focus-visible:ring-0"
        />
      </label>

      <button type="button" className={chip + ' cursor-pointer hover:text-[var(--text-0)]'} onClick={onReset}>
        Clear
      </button>
    </div>
  );
}
