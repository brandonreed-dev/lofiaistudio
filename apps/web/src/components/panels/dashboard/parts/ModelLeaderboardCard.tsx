import { useEffect, useState } from 'react';
import { ArrowUpDown, Trophy } from 'lucide-react';
import type { DashboardMetrics, ModelUsageRow } from '@lofiaistudio/shared';
import { RUNTIME_LABELS } from '@lofiaistudio/shared';
import { Pagination, pageCountFor, pageSlice } from '@/components/ui/pagination';
import { formatDuration } from '@/lib/format';
import { useDashboardStore } from '@/stores/dashboardStore';
import { modelErrorRate, modelKey, sortModelRows } from '../dashboardHelpers';
import type { LeaderboardSortKey } from '../types';
import { DashboardCard } from './shared/DashboardCard';
import { StatusPill } from './shared/StatusPill';

const COLUMNS: ReadonlyArray<{ key: LeaderboardSortKey | null; label: string; align?: 'right' }> = [
  { key: 'model', label: 'Model' },
  { key: null, label: 'Runtime' },
  { key: 'requests', label: 'Requests', align: 'right' },
  { key: 'tokensPerSecond', label: 'Tok/s', align: 'right' },
  { key: 'latency', label: 'Avg latency', align: 'right' },
  { key: 'errors', label: 'Error %', align: 'right' },
  { key: null, label: 'Share', align: 'right' },
];

function runtimeName(row: ModelUsageRow): string {
  return row.runtime ? (RUNTIME_LABELS[row.runtime as keyof typeof RUNTIME_LABELS] ?? row.runtime) : '—';
}

/**
 * The model leaderboard. Tok/s is `—` (and sorts last) where the runtime did not
 * report tokens; the model name is the button that opens the drawer.
 */
export function ModelLeaderboardCard({
  metrics,
  className,
}: {
  metrics?: DashboardMetrics | undefined;
  className?: string;
}) {
  const sortKey = useDashboardStore((state) => state.sortKey);
  const sortDirection = useDashboardStore((state) => state.sortDirection);
  const setSort = useDashboardStore((state) => state.setSort);
  const selectModel = useDashboardStore((state) => state.selectModel);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const rows = metrics ? sortModelRows(metrics.models, sortKey, sortDirection) : [];
  const totalRequests = rows.reduce((sum, row) => sum + row.requests, 0);
  const { rows: pageRows, page: currentPage } = pageSlice(rows, page, PAGE_SIZE);
  const pages = pageCountFor(rows.length, PAGE_SIZE);

  // A new sort or period is a new list; starting on page 4 of it would be arbitrary.
  useEffect(() => setPage(1), [sortKey, sortDirection, metrics?.window.from]);
  const order = (key: LeaderboardSortKey | null) =>
    key && sortKey === key ? (sortDirection === 1 ? 'ascending' : 'descending') : 'none';

  return (
    <DashboardCard
      title="Model leaderboard"
      icon={<Trophy />}
      className={className}
      action={<span className="text-xs text-[var(--text-3)]">select a model for details</span>}
      bodyClassName="overflow-x-auto px-2 pb-2 pt-1"
    >
      {rows.length === 0 ? (
        <div className="px-2 py-8 text-center text-xs text-[var(--text-2)]">
          No model usage recorded in this period yet.
        </div>
      ) : (
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column.label}
                  scope="col"
                  aria-sort={order(column.key)}
                  className={`whitespace-nowrap px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)] ${
                    column.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {column.key ? (
                    <button
                      type="button"
                      onClick={() => setSort(column.key!)}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[11px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)] hover:text-[var(--text-0)]"
                    >
                      {column.label}
                      <ArrowUpDown size={10} />
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const errorRate = modelErrorRate(row);
              return (
                <tr key={modelKey(row)} className="border-t border-[var(--border-c)] hover:bg-[var(--bg-2)]">
                  <td className="max-w-[220px] px-2 py-2">
                    <button
                      type="button"
                      onClick={() => selectModel(modelKey(row))}
                      className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left font-semibold text-[var(--text-0)] hover:text-[var(--accent)]"
                    >
                      {row.modelId}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-xs text-[var(--text-2)]">{runtimeName(row)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{row.requests.toLocaleString()}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-[var(--text-2)]">
                    {row.tokensPerSecond !== null ? row.tokensPerSecond.toFixed(1) : '—'}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-[var(--text-2)]">
                    {row.avgLatencyMs !== null ? formatDuration(row.avgLatencyMs) : '—'}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <StatusPill tone={errorRate > 2 ? 'err' : errorRate > 1 ? 'warn' : 'ok'}>
                      {errorRate.toFixed(1)}%
                    </StatusPill>
                  </td>
                  <td className="px-2 py-2 text-right">
                    <span
                      role="img"
                      aria-label={`${totalRequests > 0 ? Math.round((row.requests / totalRequests) * 100) : 0}% of requests`}
                      className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-3)] align-middle"
                    >
                      <span
                        className="block h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${totalRequests > 0 ? (row.requests / totalRequests) * 100 : 0}%` }}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <Pagination
          page={currentPage}
          pageCount={pages}
          onPage={setPage}
          label="Model leaderboard pages"
          className="border-t border-[var(--border-c)] px-2 py-2"
        />
      )}
    </DashboardCard>
  );
}
