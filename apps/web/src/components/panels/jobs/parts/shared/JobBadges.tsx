import { AlertCircle, Bot, GitBranch, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { JobStatus } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { JOB_STATUS_META, type JobTone } from '../../jobCatalog';
import type { JobKind } from '../../types';

/**
 * The panel's small shared marks: a status pill, a kind tile, a target chip and the run
 * dots.
 *
 * They live together because all four read the same two tables — `JOB_STATUS_META` for a
 * tone and the job's kind for an icon — and every surface (a schedule card, a history row,
 * the run drawer) renders the same marks. Colours are literal rgba over the theme's accent
 * variables, matching the tone palette the rest of the app uses.
 */

const TONE_PILL: Record<JobTone, string> = {
  ok: 'border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]',
  warn: 'border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] text-[var(--amber)]',
  er: 'border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
  muted: 'border-[var(--border-c)] bg-[var(--bg-3)] text-[var(--text-2)]',
  accent: 'border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] text-[var(--accent)]',
};

const TONE_TEXT: Record<JobTone, string> = {
  ok: 'text-[var(--green)]',
  warn: 'text-[var(--amber)]',
  er: 'text-[var(--red)]',
  muted: 'text-[var(--text-2)]',
  accent: 'text-[var(--accent)]',
};

/** A status's text colour, for a line that names it rather than wearing a pill. */
export function statusTextClass(status: JobStatus): string {
  return TONE_TEXT[JOB_STATUS_META[status].tone];
}

/** A pill in one of the tone colours — for a figure that is not a run status. */
export function JobTonePill({
  tone,
  children,
  className,
}: {
  tone: JobTone;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-xl border px-2 py-0.5 text-[11px] font-semibold',
        TONE_PILL[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The status pill. Label and tone both come from the shared table. */
export function JobStatusPill({ status, className }: { status: JobStatus; className?: string | undefined }) {
  return (
    <JobTonePill tone={JOB_STATUS_META[status].tone} className={className}>
      {JOB_STATUS_META[status].label}
    </JobTonePill>
  );
}

const KIND_ICONS: Record<JobKind, LucideIcon> = {
  workflow: GitBranch,
  agent: Bot,
  // A job that names neither cannot be run — the run route answers with a 400 — so the tile
  // says so rather than showing a neutral workflow icon.
  unconfigured: AlertCircle,
};

/** The tile that says what a job runs. */
export function JobKindIcon({ kind, className }: { kind: JobKind; className?: string | undefined }) {
  const Icon = KIND_ICONS[kind];
  return (
    <div
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgba(124,92,255,0.15)] text-[var(--accent)]',
        kind === 'unconfigured' && 'bg-[rgba(239,68,68,0.12)] text-[var(--red)]',
        className,
      )}
      aria-hidden="true"
    >
      <Icon size={18} />
    </div>
  );
}

const DOT_CLASSES: Record<JobStatus, string> = {
  completed: 'bg-[var(--green)]',
  failed: 'bg-[var(--red)]',
  cancelled: 'bg-[var(--amber)]',
  running: 'bg-[var(--accent)]',
  pending: 'bg-[var(--text-3)]',
};

/**
 * The last runs as dots, oldest first; a `null` slot is "no run in that slot".
 *
 * Decorative (`aria-hidden`), like the Activity panel's type ring: fourteen dots announced
 * one by one is noise, and the line beside them already states the last run's status and
 * when it was.
 */
export function JobRunDots({ statuses }: { statuses: (JobStatus | null)[] }) {
  return (
    <div className="flex gap-0.5" aria-hidden="true">
      {statuses.map((status, index) => (
        <span
          key={index}
          className={cn('h-3.5 w-[7px] rounded-[2px]', status === null ? 'bg-[var(--bg-3)]' : DOT_CLASSES[status])}
        />
      ))}
    </div>
  );
}
