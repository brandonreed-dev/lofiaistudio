/**
 * Panel-local types for the Jobs panel.
 *
 * These live here rather than in the helper modules so the pure helpers stay about
 * behaviour and the shared shapes have one home (see `docs/panel-refactor-pattern.md`,
 * "File layout").
 */

import type { JobEventType, JobStatus, TaskScheduleTrigger } from '@lofiaistudio/shared';

/**
 * The four views of the panel, in tab order.
 *
 * A tab id is the **trigger** it lists, plus `'history'` — so a job's trigger selects its
 * tab directly, and a trigger added to the union cannot quietly lose its tab.
 */
export type JobsTab = 'schedule' | 'event' | 'manual' | 'history';

/**
 * What a job runs.
 *
 * **Derived, never stored twice**: `workflowId` present means a workflow, otherwise
 * `agentId` means an agent. `'unconfigured'` is a job that names neither — which the
 * scheduler can never fire and the run route answers with a 400, so the card says so
 * rather than showing a blank target.
 */
export type JobKind = 'workflow' | 'agent' | 'unconfigured';

/** A job that does name something to run. */
export type JobTargetKind = Exclude<JobKind, 'unconfigured'>;

/** The History tab's status filter; `'all'` is the default. */
export type JobRunStatusFilter = JobStatus | 'all';

export interface JobRunFilters {
  status: JobRunStatusFilter;
  /** A `TaskSchedule` id, or `''` for every job. */
  jobId: string;
  query: string;
}

/**
 * One run of a job, from **either** source.
 *
 * A schedule can name a workflow or an agent, and the two record their runs in different
 * collections (`workflowRuns` and `agentRuns`). Merging them into one row shape is what
 * lets a single figure — the KPI row, the heatmap, the history list — describe both, and
 * it is why an agent-scheduled job's activity is visible at all: the panel used to read
 * only `workflowRuns`, so half the jobs were invisible in every figure.
 */
export interface JobRun {
  id: string;
  /**
   * The `TaskSchedule` this run came from, when it can be resolved.
   *
   * A workflow run carries its schedule id in `input.taskId` (the run route passes it);
   * an agent run carries `scheduleId`. `null` means the job has since been deleted, so
   * the row keeps its own name rather than disappearing from history.
   */
  jobId: string | null;
  jobName: string;
  kind: JobTargetKind;
  /** The workflow or agent name that ran. */
  target: string;
  status: JobStatus;
  trigger: TaskScheduleTrigger;
  startedAt: string;
  /** `null` while a run is still in flight, or when it reported no timing. */
  durationMs: number | null;
  error?: string;
  /** Node output, for a workflow run. An agent run has none — see `docs/agents.md`. */
  output?: Record<string, unknown>;
}

/** The six measured figures at the top of the panel. */
export type JobKpiId = 'active' | 'runs' | 'success' | 'duration' | 'next' | 'failed';

export interface JobKpi {
  id: JobKpiId;
  /** The formatted figure, or `'—'` when nothing was measured. */
  value: string;
  /** Percentage change against the previous window, or `null` when there is no baseline. */
  delta: number | null;
  /** e.g. `measured 3 of 8 runs` — why a figure covers less than the whole set. */
  coverage?: string;
  /** A per-bucket series for the sparkline, when the figure has one. */
  series?: number[];
  /** True when a fall is the good direction (`failed`). */
  inverse?: boolean;
}

/** One job's lane on the "upcoming runs" timeline. */
export interface JobUpcomingLane {
  jobId: string;
  jobName: string;
  /** Epoch milliseconds, ascending. Capped — see `truncated`. */
  times: number[];
  /**
   * True when the per-job cap was reached before the window ended.
   *
   * A minute-by-minute schedule has 1,440 runs in a day; the lane draws a capped band and
   * says so, rather than drawing a band that stops as though the job stopped.
   */
  truncated: boolean;
}

/** The runs of one local day, for the History tab's day headers. */
export interface JobRunGroup {
  /** `YYYY-MM-DD`. */
  key: string;
  label: string;
  runs: JobRun[];
}

/** The frequency shapes the schedule builder can compose. */
export type JobFrequency = 'minutes' | 'hours' | 'daily' | 'weekly' | 'monthly' | 'custom';

/**
 * The schedule builder's fields.
 *
 * Held as *parts* rather than as an expression so the builder can round-trip a stored
 * expression back into the controls a person set — `draftFromCron` fills these in, and
 * `composeCron` turns them back into one string.
 */
export interface JobScheduleSpec {
  frequency: JobFrequency;
  /** Every N minutes / hours. Clamped to `CRON_FIELD_LIMITS`. */
  every: number;
  /** The minute past the hour, for `hours`. */
  atMinute: number;
  /** `HH:MM`, for daily / weekly / monthly. */
  atTime: string;
  /** Weekday numbers (0 = Sunday), for `weekly`. */
  days: number[];
  /** Day of the month, for `monthly`. */
  dayOfMonth: number;
  /** The raw expression, for `custom`. */
  expression: string;
}

/**
 * The editor's whole form.
 *
 * The **only** writable state the lightbox owns: the live preview, the unsaved marker and
 * `Ctrl+S` all need it in hand, and the conversions to and from a `TaskSchedule` are pure
 * functions so the payload is unit-tested rather than implied by the markup (the
 * `AgentLightbox` precedent).
 */
export interface JobDraft {
  /** `null` for a job that does not exist yet. */
  id: string | null;
  name: string;
  trigger: TaskScheduleTrigger;
  kind: JobTargetKind;
  /** The `workflows` or `agents` row id, or `''` when nothing is picked. */
  targetId: string;
  /** The event this job listens for, or `''` — only read when the trigger is `event`. */
  event: JobEventType | '';
  enabled: boolean;
  schedule: JobScheduleSpec;
}
