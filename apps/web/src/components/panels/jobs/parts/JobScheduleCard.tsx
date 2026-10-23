import { Pencil, Play } from 'lucide-react';
import type { Agent, TaskSchedule, Workflow } from '@lofiaistudio/shared';
import { scheduleTrigger } from '@lofiaistudio/shared';
import { relativeTime } from '@/components/ui/feedback';
import { Switch } from '@/components/ui/switch';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { JOB_TRIGGER_LABELS } from '../jobCatalog';
import { formatCountdown, jobCadence, jobKind, jobLastRun, jobNextRun, jobRunDots, jobTargetName } from '../jobHelpers';
import type { JobRun } from '../types';
import { JobCardMenu, type JobMenuAction } from './JobCardMenu';
import { JobKindIcon, JobRunDots, statusTextClass } from './shared/JobBadges';

/**
 * One job.
 *
 * Three things the card is careful about:
 *
 *  - **The cadence shows the expression beside its label.** `describeCron` answers "Custom
 *    schedule" for anything it is not certain about, so the raw text is what a reader checks.
 *  - **The next run is derived from the expression** (`jobNextRun`), the same call the
 *    timeline makes, so the two cannot disagree. A job the tick will not fire reads
 *    `paused` or `not scheduled` instead of a countdown.
 *  - **The switch appears only where a flag decides something** — the tick for a scheduled
 *    job, the dispatcher for an event-driven one. A manual job has none, and a job that
 *    names nothing to run offers no Run button (the run route would answer with a 400).
 */
export interface JobScheduleCardProps {
  schedule: TaskSchedule;
  workflows: Workflow[];
  agents: Agent[];
  runs: JobRun[];
  now: Date;
  onAction: (action: JobMenuAction, schedule: TaskSchedule) => void;
}

export function JobScheduleCard({ schedule, workflows, agents, runs, now, onAction }: JobScheduleCardProps) {
  const trigger = scheduleTrigger(schedule);
  const kind = jobKind(schedule);
  const target = jobTargetName(schedule, workflows, agents);
  const last = jobLastRun(schedule, runs);
  const next = jobNextRun(schedule, now);
  const canToggle = trigger !== 'manual';

  const nextPrimary = !schedule.enabled
    ? 'paused'
    : next
      ? `in ${formatCountdown(Date.parse(next) - now.getTime())}`
      : 'not scheduled';
  const nextSecondary =
    schedule.enabled && next
      ? new Date(next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })
      : '';

  return (
    <div
      className={cn(
        'grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3 transition-colors hover:border-[var(--accent)] xl:grid-cols-[44px_minmax(0,1fr)_120px_auto]',
        !schedule.enabled && 'opacity-60',
      )}
    >
      <JobKindIcon kind={kind} />

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
          <span className="truncate">{schedule.name}</span>
          {kind === 'unconfigured' && (
            <span className="text-[11px] font-semibold text-[var(--red)]">nothing to run</span>
          )}
        </div>

        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
          <span>{jobCadence(schedule)}</span>
          {schedule.cron ? (
            <code className="rounded-[3px] bg-[var(--bg-3)] px-1.5 py-px font-mono text-[11px] text-[var(--text-1)]">
              {schedule.cron}
            </code>
          ) : null}
        </div>

        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-2)]">
          <span>{JOB_TRIGGER_LABELS[trigger]}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{target}</span>
          <span aria-hidden="true">·</span>
          {last ? (
            <span>
              last <span className={cn('font-semibold', statusTextClass(last.status))}>{last.status}</span>{' '}
              {relativeTime(last.startedAt)}
              {last.durationMs === null ? '' : ` · ${formatDuration(last.durationMs)}`}
            </span>
          ) : (
            <span>never run</span>
          )}
        </div>

        <div className="mt-1.5">
          <JobRunDots statuses={jobRunDots(schedule, runs)} />
        </div>
      </div>

      <div className="hidden text-right xl:block">
        <div className={cn('text-[15px] font-semibold', !schedule.enabled && 'text-[var(--text-2)]')}>
          {nextPrimary}
        </div>
        {nextSecondary ? <div className="text-xs text-[var(--text-2)]">{nextSecondary}</div> : null}
      </div>

      <div className="flex items-center gap-1">
        {canToggle ? (
          <Switch
            checked={schedule.enabled}
            label={`${schedule.enabled ? 'Pause' : 'Enable'} ${schedule.name}`}
            onChange={() => onAction('toggle', schedule)}
          />
        ) : null}

        {kind === 'unconfigured' ? null : (
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-3)]"
            onClick={() => onAction('run', schedule)}
          >
            <Play size={13} />
            Run
          </button>
        )}

        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => onAction('edit', schedule)}
        >
          <Pencil size={13} />
          Edit
        </button>

        <JobCardMenu
          name={schedule.name}
          cron={schedule.cron}
          enabled={schedule.enabled}
          canToggle={canToggle}
          onAction={(action) => onAction(action, schedule)}
        />
      </div>
    </div>
  );
}
