import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { useJobsStore } from '@/stores/jobsStore';
import { JOB_STATUSES, JOB_STATUS_META } from '../jobCatalog';
import { filterRuns, groupRunsByDay, runStatusCounts } from '../jobHelpers';
import type { JobRun } from '../types';
import { JobRunRow } from './JobRunRow';

/**
 * Every recorded run, from both sources.
 *
 * The panel holds **one** run list and filters it in the browser: the status chips, the
 * search, the day groups and the chip counts all read the same rows, so a count cannot
 * disagree with the list beneath it. That is the Activity panel's rule, and it is why a
 * filter click costs no request.
 *
 * Rows are grouped by local day and paged at 30 — a job that fires every fifteen minutes
 * fills a week of history on its own.
 */

const PAGE_SIZE = 30;

export function JobsHistoryTab({
  runs,
  jobs,
  now,
  searchRef,
  onOpenRun,
}: {
  runs: JobRun[];
  jobs: TaskSchedule[];
  now: Date;
  searchRef: RefObject<HTMLInputElement>;
  onOpenRun: (id: string) => void;
}) {
  const status = useJobsStore((state) => state.status);
  const jobId = useJobsStore((state) => state.jobId);
  const query = useJobsStore((state) => state.query);
  const setRunStatus = useJobsStore((state) => state.setRunStatus);
  const setRunJob = useJobsStore((state) => state.setRunJob);
  const setRunQuery = useJobsStore((state) => state.setRunQuery);
  const clearRunFilters = useJobsStore((state) => state.clearRunFilters);
  const selectedRunId = useJobsStore((state) => state.selectedRunId);

  const [shown, setShown] = useState(PAGE_SIZE);
  // A changed filter starts from the first page again, so "Show more" cannot leave rows on
  // screen that the filter excluded.
  useEffect(() => setShown(PAGE_SIZE), [status, jobId, query]);

  const counts = useMemo(() => runStatusCounts(runs), [runs]);
  const visible = useMemo(() => filterRuns(runs, { status, jobId, query }), [runs, status, jobId, query]);
  const groups = useMemo(() => groupRunsByDay(visible, now), [visible, now]);
  const paged = useMemo(() => {
    let remaining = shown;
    return groups
      .map((group) => {
        const rows = group.runs.slice(0, Math.max(0, remaining));
        remaining -= rows.length;
        return { key: group.key, label: group.label, runs: rows };
      })
      .filter((group) => group.runs.length > 0);
  }, [groups, shown]);

  // Only a job that appears in the history is offered — a filter that can match nothing is a
  // dead end. A run whose job was deleted has no id to match, so it shows under "All jobs".
  const jobOptions = useMemo(() => jobs.filter((job) => runs.some((run) => run.jobId === job.id)), [jobs, runs]);

  const filtered = status !== 'all' || jobId !== '' || query !== '';

  return (
    <>
      <div className="mb-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
            <StatusChip label="All" count={runs.length} active={status === 'all'} onClick={() => setRunStatus('all')} />
            {JOB_STATUSES.map((id) => (
              <StatusChip
                key={id}
                label={JOB_STATUS_META[id].label}
                count={counts[id]}
                active={status === id}
                onClick={() => setRunStatus(id)}
              />
            ))}
          </div>

          <span className="flex-1" />

          <input
            ref={searchRef}
            type="search"
            aria-label="Search runs"
            placeholder="Search runs…"
            className="h-7 w-[190px] rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 text-xs text-[var(--text-0)]"
            value={query}
            onChange={(event) => setRunQuery(event.target.value)}
          />

          <label className="sr-only" htmlFor="jobs-history-job">
            Job
          </label>
          <select
            id="jobs-history-job"
            className="h-7 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2 text-xs text-[var(--text-0)]"
            value={jobId}
            onChange={(event) => setRunJob(event.target.value)}
          >
            <option value="">All jobs</option>
            {jobOptions.map((job) => (
              <option key={job.id} value={job.id}>
                {job.name}
              </option>
            ))}
          </select>

          {filtered ? (
            <button
              type="button"
              className="cursor-pointer border-0 bg-transparent px-2 text-xs text-[var(--accent)]"
              onClick={clearRunFilters}
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No runs match these filters."
          subtitle={
            runs.length ? 'Clear them to see the whole history.' : 'A job writes a run here the first time it fires.'
          }
        />
      ) : (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]">
          {paged.map((group) => (
            <div key={group.key}>
              <div className="bg-[var(--bg-2)] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-2)]">
                {group.label}
              </div>
              {group.runs.map((run) => (
                <JobRunRow key={run.id} run={run} selected={run.id === selectedRunId} onOpen={onOpenRun} />
              ))}
            </div>
          ))}

          {visible.length > shown ? (
            <div className="border-t border-[var(--border-c)] p-3 text-center">
              <button
                type="button"
                className="cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-[var(--bg-3)]"
                onClick={() => setShown((current) => current + PAGE_SIZE)}
              >
                Show more · {visible.length - shown} remaining
              </button>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

function StatusChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2 text-xs font-semibold transition-colors',
        active
          ? 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-0)]'
          : 'border-transparent bg-transparent text-[var(--text-2)] hover:bg-[var(--bg-3)]',
      )}
      onClick={onClick}
    >
      {label}
      <span className="text-[11px] text-[var(--text-3)]">{count}</span>
    </button>
  );
}
