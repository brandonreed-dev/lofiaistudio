import { useEffect, useMemo, useState } from 'react';
import type { SkillRun, SkillRunStatus, SkillRunTrigger } from '@lofiaistudio/shared';
import { EmptyState, ErrorState, LoadingState, relativeTime } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { Pagination, pageCountFor, pageSlice } from '@/components/ui/pagination';
import { formatDuration } from '@/lib/format';
import { useSkillRuns } from '@/lib/queries/skillRuns';

const STATUS_LABEL: Record<SkillRunStatus, string> = {
  completed: 'Completed',
  failed: 'Failed',
  skipped: 'Skipped',
};

const STATUS_CLASS: Record<SkillRunStatus, string> = {
  completed: 'text-[var(--green)]',
  failed: 'text-[var(--red)]',
  skipped: 'text-[var(--text-3)]',
};

const TRIGGER_LABEL: Record<SkillRunTrigger, string> = {
  panel: 'Panel',
  agent: 'Agent',
  workflow: 'Workflow',
};

const PAGE_SIZE = 10;

/**
 * Every recorded skill execution.
 *
 * The runs are the measurement the Skills panel's figures are derived from, so this tab is the
 * evidence behind them: what ran, from where, whether it finished, and how long it took. It is a
 * read — there is no cancel, because a skill call is short and nothing observes it mid-flight.
 */
export function SkillHistoryTab() {
  const { data: runs = [], isLoading, isError, refetch } = useSkillRuns({ limit: 1000 });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return runs;
    return runs.filter(
      (run) =>
        run.skillName.toLowerCase().includes(query) ||
        run.trigger.toLowerCase().includes(query) ||
        run.status.toLowerCase().includes(query) ||
        (run.error ?? '').toLowerCase().includes(query),
    );
  }, [runs, search]);

  const { rows, page: currentPage } = pageSlice(filtered, page, PAGE_SIZE);
  const pages = pageCountFor(filtered.length, PAGE_SIZE);

  useEffect(() => setPage(1), [search]);

  if (isLoading) return <LoadingState />;
  if (isError) {
    return (
      <ErrorState
        title="Skill history could not be loaded"
        message="The server did not answer /api/skillRuns."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-c)] px-4 py-3">
        <b className="text-sm font-semibold">History</b>
        <span className="text-xs text-[var(--text-2)]">{filtered.length} runs</span>
        <span className="flex-1" />
        <Input
          className="h-8 w-56"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search runs…"
          aria-label="Search skill runs"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="p-4">
          <EmptyState
            title={runs.length === 0 ? 'No skill runs yet.' : 'No runs match this search.'}
            subtitle={
              runs.length === 0
                ? 'Run a skill from its Test tab, or let an agent call one.'
                : 'Clear the search to see every run.'
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead className="border-b border-[var(--border-c)] text-left text-[11px] uppercase tracking-[0.05em] text-[var(--text-2)]">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold">
                  Skill
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Trigger
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Status
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Duration
                </th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">
                  When
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((run: SkillRun) => (
                <tr key={run.id} className="border-b border-[var(--border-c)] last:border-b-0">
                  <td className="max-w-[260px] px-4 py-2">
                    <span className="block truncate font-semibold text-[var(--text-0)]">{run.skillName}</span>
                    {run.error && <span className="block truncate text-[11px] text-[var(--red)]">{run.error}</span>}
                  </td>
                  <td className="px-3 py-2 text-[var(--text-2)]">{TRIGGER_LABEL[run.trigger] ?? run.trigger}</td>
                  <td className={`px-3 py-2 font-semibold ${STATUS_CLASS[run.status] ?? ''}`}>
                    {STATUS_LABEL[run.status] ?? run.status}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-[var(--text-2)]">
                    {run.durationMs !== undefined ? formatDuration(run.durationMs) : '—'}
                  </td>
                  <td className="px-4 py-2 text-right text-[var(--text-3)]">{relativeTime(run.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <Pagination
          page={currentPage}
          pageCount={pages}
          onPage={setPage}
          label="Skill history pages"
          className="border-t border-[var(--border-c)] px-4 py-2.5"
        />
      )}
    </div>
  );
}
