import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { JobRun } from '../types';
import { JobKindIcon, JobStatusPill } from './shared/JobBadges';

/**
 * One run in the History list.
 *
 * The **run's name is the button**, not the row: a clickable `<div>` would announce the whole
 * row as one control and swallow the cell semantics, and a `<tr>` with an `onClick` is not a
 * tab stop — the rule the Activity panel's log follows. Everything else in the row is text.
 */
export function JobRunRow({ run, selected, onOpen }: { run: JobRun; selected: boolean; onOpen: (id: string) => void }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[34px_minmax(0,1fr)_auto] items-center gap-3 border-t border-[var(--border-c)] px-4 py-2.5 transition-colors first:border-t-0 hover:bg-[var(--bg-2)] xl:grid-cols-[34px_minmax(0,1fr)_110px_90px_170px]',
        selected && 'bg-[var(--bg-2)]',
      )}
    >
      <JobKindIcon kind={run.kind} className="h-[34px] w-[34px] rounded-[10px]" />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:text-[var(--accent)]"
            onClick={() => onOpen(run.id)}
          >
            {run.target}
          </button>
          <JobStatusPill status={run.status} />
        </div>
        <div className="mt-0.5 truncate text-xs text-[var(--text-2)]">
          triggered by {run.trigger}
          {run.error ? <span className="text-[var(--red)]"> · {run.error}</span> : null}
        </div>
      </div>

      <span className="hidden truncate text-xs text-[var(--text-2)] xl:block">{run.jobName}</span>
      <span className="hidden text-right text-xs text-[var(--text-2)] xl:block">
        {/* A run still in flight, or one that reported no timing, has no duration to show. */}
        {run.durationMs === null ? '—' : formatDuration(run.durationMs)}
      </span>
      <span className="hidden text-right text-xs text-[var(--text-2)] xl:block">
        {new Date(run.startedAt).toLocaleString(undefined, {
          month: 'numeric',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })}
      </span>
    </div>
  );
}
