import type { JobStatus, TaskScheduleTrigger } from '@lofiaistudio/shared';
import type { JobFrequency, JobKpiId, JobsTab } from './types';

/**
 * The Jobs panel's presentation tables.
 *
 * Colours are literal hex rather than CSS variables because they are *data* colours (a
 * status's severity, a KPI card's identity) that must read the same in both themes — the
 * `taskCatalog` rule. Every table is exhaustively typed against a shared union, so adding
 * a status or a trigger breaks the build rather than silently dropping a row.
 */

/** The tones a status pill can wear. */
export type JobTone = 'ok' | 'warn' | 'er' | 'muted' | 'accent';

export interface JobStatusDef {
  label: string;
  tone: JobTone;
}

/**
 * The five statuses, in the order the History filter offers them.
 *
 * `JOB_STATUS_META` is a `Record<JobStatus, …>`, so this array and the shared union cannot
 * drift: a sixth status fails to compile until it is given a tone.
 */
export const JOB_STATUSES: readonly JobStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled'];

export const JOB_STATUS_META: Record<JobStatus, JobStatusDef> = {
  pending: { label: 'Pending', tone: 'muted' },
  running: { label: 'Running', tone: 'accent' },
  completed: { label: 'Completed', tone: 'ok' },
  failed: { label: 'Failed', tone: 'er' },
  cancelled: { label: 'Cancelled', tone: 'warn' },
};

/** A tab, with the trigger it lists (`null` for History). */
export interface JobTabDef {
  id: JobsTab;
  label: string;
  trigger: TaskScheduleTrigger | null;
}

/** The four tabs, in order. A tab's id is the trigger it lists. */
export const JOB_TABS: readonly JobTabDef[] = [
  { id: 'schedule', label: 'Scheduled', trigger: 'schedule' },
  { id: 'event', label: 'Event-driven', trigger: 'event' },
  { id: 'manual', label: 'Manual', trigger: 'manual' },
  { id: 'history', label: 'History', trigger: null },
];

/** What each trigger is called on a card and in the editor's When picker. */
export const JOB_TRIGGER_LABELS: Record<TaskScheduleTrigger, string> = {
  schedule: 'On a schedule',
  event: 'When something happens',
  manual: 'On demand',
};

/** The schedule builder's frequency choices, in order. */
export interface JobFrequencyDef {
  id: JobFrequency;
  label: string;
}

export const JOB_FREQUENCIES: readonly JobFrequencyDef[] = [
  { id: 'minutes', label: 'Every N minutes' },
  { id: 'hours', label: 'Every N hours' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'custom', label: 'Custom cron' },
];

/** A KPI card, with the accent it wears. */
export interface JobKpiDef {
  id: JobKpiId;
  label: string;
  color: string;
}

export const JOB_KPI_CARDS: readonly JobKpiDef[] = [
  { id: 'active', label: 'Active jobs', color: '#6d4aff' },
  { id: 'runs', label: 'Runs · 7 days', color: '#0ea5e9' },
  { id: 'success', label: 'Success rate', color: '#12a36b' },
  { id: 'duration', label: 'Avg duration', color: '#e08a1e' },
  { id: 'next', label: 'Next run in', color: '#8e3fd1' },
  { id: 'failed', label: 'Failed · 7 days', color: '#e5484d' },
];

/** The window every run figure covers, in days. */
export const JOB_RUN_WINDOW_DAYS = 7;

/** How many recent runs a schedule card draws as dots. */
export const JOB_RUN_DOTS = 14;

/** The span the "upcoming runs" timeline covers, in hours. */
export const JOB_TIMELINE_HOURS = 24;

/**
 * The most future runs computed per job for the timeline.
 *
 * A minute-by-minute schedule has 1,440 runs in a day; drawing them all is neither useful
 * nor cheap. The lane is capped, and a dense schedule reading as a band is what the
 * density means anyway.
 */
export const JOB_TIMELINE_MAX_RUNS_PER_JOB = 200;

/**
 * The tone a success rate wears.
 *
 * `null` means nothing finished — a cancellation is not a failure — so it gets the muted
 * tone rather than the red one, which would read as "all of them failed". The two thresholds
 * are the design mock's.
 */
export function jobRateTone(rate: number | null): JobTone {
  if (rate === null) return 'muted';
  if (rate >= 97) return 'ok';
  if (rate >= 90) return 'warn';
  return 'er';
}
