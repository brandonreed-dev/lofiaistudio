import { cn } from '@/lib/utils';
import { Pagination, pageCountFor, pageSlice } from '@/components/ui/pagination';
import type { ActivityDensity, ActivityEventLike, ActivitySortKey } from '../types';
import { ActivityLogRow } from './ActivityLogRow';

function SortHeader({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  className,
}: {
  label: string;
  sortKey: ActivitySortKey;
  activeKey: ActivitySortKey;
  direction: 1 | -1;
  onSort: (key: ActivitySortKey) => void;
  className?: string;
}) {
  const active = activeKey === sortKey;
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === 1 ? 'ascending' : 'descending') : 'none'}
      className={cn('px-2 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.05em]', className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--text-0)]"
      >
        {label}
        {active && <span aria-hidden="true">{direction === 1 ? '↑' : '↓'}</span>}
      </button>
    </th>
  );
}

/** The event log: sortable, paged, with the truncation and empty states stated. */
export function ActivityLogCard({
  events,
  page,
  pageSize,
  onPage,
  density,
  onDensity,
  sortKey,
  sortDirection,
  onSort,
  selectedId,
  onOpen,
  projectNames,
  truncated,
  totalLoaded,
  hasFilters,
  onClearFilters,
}: {
  events: ActivityEventLike[];
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  density: ActivityDensity;
  onDensity: (density: ActivityDensity) => void;
  sortKey: ActivitySortKey;
  sortDirection: 1 | -1;
  onSort: (key: ActivitySortKey) => void;
  selectedId: string | null;
  onOpen: (event: ActivityEventLike) => void;
  projectNames: Record<string, string>;
  truncated: boolean;
  totalLoaded: number;
  hasFilters: boolean;
  onClearFilters: () => void;
}) {
  const { rows, page: currentPage } = pageSlice(events, page, pageSize);
  const pages = pageCountFor(events.length, pageSize);

  return (
    <section className="min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <b className="text-sm font-semibold">Event log</b>
        <span className="text-xs text-[var(--text-2)]">{events.length} events</span>
        {truncated && (
          <span className="text-[11px] text-[var(--amber)]" title="The API caps one request at 1,000 rows">
            Showing the most recent {totalLoaded} of this window
          </span>
        )}
        <span className="flex-1" />
        <div className="flex rounded-lg bg-[var(--bg-3)] p-0.5" role="group" aria-label="Row density">
          {(['detailed', 'compact'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={density === option}
              onClick={() => onDensity(option)}
              className={cn(
                'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize',
                density === option
                  ? 'bg-[var(--bg-1)] text-[var(--text-0)] shadow-sm'
                  : 'text-[var(--text-2)] hover:text-[var(--text-0)]',
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto min-h-[320px]">
        <table className="w-full table-auto border-collapse">
          <caption className="sr-only">Activity events, newest first by default</caption>
          <thead className="border-b border-[var(--border-c)] text-[var(--text-2)]">
            <tr>
              <th scope="col" className="w-1 p-0">
                <span className="sr-only">Outcome</span>
              </th>
              <SortHeader
                label="Type"
                sortKey="type"
                activeKey={sortKey}
                direction={sortDirection}
                onSort={onSort}
                className="w-[128px]"
              />
              <SortHeader label="Event" sortKey="title" activeKey={sortKey} direction={sortDirection} onSort={onSort} />
              <th
                scope="col"
                className="hidden w-[170px] px-2 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.05em] md:table-cell"
              >
                Model · runtime
              </th>
              <SortHeader
                label="Duration"
                sortKey="duration"
                activeKey={sortKey}
                direction={sortDirection}
                onSort={onSort}
                className="hidden w-[90px] text-right lg:table-cell"
              />
              <SortHeader
                label="Tokens"
                sortKey="tokens"
                activeKey={sortKey}
                direction={sortDirection}
                onSort={onSort}
                className="hidden w-[80px] text-right lg:table-cell"
              />
              <th
                scope="col"
                className="w-[86px] px-2 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.05em]"
              >
                Status
              </th>
              <SortHeader
                label="Time"
                sortKey="time"
                activeKey={sortKey}
                direction={sortDirection}
                onSort={onSort}
                className="w-[150px] text-right"
              />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-xs text-[var(--text-2)]">
                  {hasFilters ? (
                    <>
                      No events match these filters.{' '}
                      <button
                        type="button"
                        onClick={onClearFilters}
                        className="cursor-pointer font-semibold text-[var(--accent)] hover:underline"
                      >
                        Clear filters
                      </button>
                    </>
                  ) : (
                    'No events recorded in this window.'
                  )}
                </td>
              </tr>
            ) : (
              rows.map((event) => (
                <ActivityLogRow
                  key={event.id}
                  event={event}
                  dense={density === 'compact'}
                  selected={selectedId === event.id}
                  {...(event.projectId ? { projectName: projectNames[event.projectId] } : {})}
                  onOpen={onOpen}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-c)] p-3">
          <span className="text-[11px] text-[var(--text-3)]">
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, events.length)} of{' '}
            {events.length}
          </span>
          <Pagination page={currentPage} pageCount={pages} onPage={onPage} label="Activity pages" />
        </div>
      )}
    </section>
  );
}
