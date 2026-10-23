import type {
  Agent,
  AgentRun,
  JobStatus,
  TaskSchedule,
  TaskScheduleTrigger,
  Workflow,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { computeNextRunAt, describeCron, jobEventLabel, nextRuns, scheduleTrigger } from '@lofiaistudio/shared';
import { durationBetween, formatDuration } from '@/lib/format';
import {
  JOB_RUN_DOTS,
  JOB_RUN_WINDOW_DAYS,
  JOB_TABS,
  JOB_TIMELINE_MAX_RUNS_PER_JOB,
  JOB_TIMELINE_HOURS,
} from './jobCatalog';
import type { JobKind, JobKpi, JobRun, JobRunFilters, JobRunGroup, JobsTab, JobUpcomingLane } from './types';

/**
 * The Jobs panel's rules, without a DOM.
 *
 * Three ideas hold this file together:
 *
 *  - **A job's kind and trigger are derived, never stored twice.** `workflowId` means a
 *    workflow, `agentId` means an agent, and an absent trigger means a cron schedule.
 *  - **A run is a run, whatever ran it.** A schedule can name a workflow or an agent, and
 *    the two write to different collections; merging them into one `JobRun` is what lets a
 *    single figure describe both. Reading only `workflowRuns` — which the panel used to do
 *    — made every agent-backed job invisible in the KPIs, the heatmap and the history.
 *  - **A figure with no measurement is not zero.** A run that reported no duration is left
 *    out of an average and counted in a caption; a job with no readable expression has no
 *    next run rather than a made-up one.
 */

// ─── A job's identity ────────────────────────────────────────────────────────

/** What a job runs, from the record. */
export function jobKind(schedule: TaskSchedule): JobKind {
  if (schedule.workflowId) return 'workflow';
  if (schedule.agentId) return 'agent';
  return 'unconfigured';
}

/** The id of the workflow or agent this job runs. */
export function jobTargetId(schedule: TaskSchedule): string | undefined {
  return schedule.workflowId ?? schedule.agentId;
}

/**
 * The name of what this job runs.
 *
 * A schedule stores an id, so the name comes from the collection — and a job whose target
 * has since been deleted says so rather than rendering a bare id.
 */
export function jobTargetName(schedule: TaskSchedule, workflows: Workflow[], agents: Agent[]): string {
  if (schedule.workflowId) {
    return workflows.find((workflow) => workflow.id === schedule.workflowId)?.name ?? 'Missing workflow';
  }
  if (schedule.agentId) {
    return agents.find((agent) => agent.id === schedule.agentId)?.name ?? 'Missing agent';
  }
  return 'Nothing configured';
}

/**
 * The cadence line on a card: what makes this job run.
 *
 * The raw expression is rendered beside this everywhere it appears, because a label a
 * reader cannot check is worse than no label — `describeCron` answers `Custom schedule`
 * for anything it is not certain about.
 */
export function jobCadence(schedule: TaskSchedule): string {
  const trigger = scheduleTrigger(schedule);
  if (trigger === 'manual') return 'On demand';
  if (trigger === 'event') {
    return schedule.event ? jobEventLabel(schedule.event) : 'No event chosen';
  }
  if (!schedule.cron) return 'No schedule set';
  return describeCron(schedule.cron);
}

/**
 * When this job will next run, as an ISO string, or `null`.
 *
 * Derived from the expression rather than read from `nextRunAt`, because the stored value
 * is only as fresh as the scheduler's last tick — and a job created through the
 * quick-create drawer used to be handed a flat "+30 minutes" guess. Deriving means the
 * card and the upcoming-runs timeline, which reads the same expression, cannot disagree.
 *
 * `nextRunAt` is the fallback for a job whose expression the parser rejects: it is the
 * scheduler's own answer, and the card is not blank for a job the tick has not disabled
 * yet.
 *
 * A disabled job, or one the tick will never fire, has no next run at all.
 */
export function jobNextRun(schedule: TaskSchedule, now: Date = new Date()): string | null {
  if (!schedule.enabled) return null;
  if (scheduleTrigger(schedule) !== 'schedule') return null;
  if (schedule.cron) {
    try {
      return computeNextRunAt(schedule.cron, now);
    } catch {
      // Falls through to the stored value.
    }
  }
  return schedule.nextRunAt ?? null;
}

// ─── Runs, from either source ────────────────────────────────────────────────

/** The trigger a run belongs to: the job's own when it still exists, else the run's. */
function jobRunTrigger(schedule: TaskSchedule | undefined, runTrigger: string): TaskScheduleTrigger {
  if (schedule) return scheduleTrigger(schedule);
  // An orphaned run keeps the shape it recorded. A workflow run the scheduler fired
  // records `'task'`, and an agent run fired by a schedule records `'schedule'`.
  return runTrigger === 'manual' ? 'manual' : 'schedule';
}

function workflowRunToJobRun(run: WorkflowRun, schedules: Map<string, TaskSchedule>): JobRun {
  // The run route passes `{ taskId }` as input and the runner persists it, which is the
  // only correlation between a workflow run and the schedule that started it.
  const taskId = typeof run.input?.taskId === 'string' ? run.input.taskId : null;
  const schedule = taskId ? schedules.get(taskId) : undefined;
  return {
    id: run.id,
    jobId: schedule?.id ?? null,
    jobName: schedule?.name ?? run.workflowName,
    kind: 'workflow',
    target: run.workflowName,
    status: run.status,
    trigger: jobRunTrigger(schedule, run.trigger),
    startedAt: run.startedAt,
    durationMs: durationBetween(run.startedAt, run.completedAt),
    ...(run.error === undefined ? {} : { error: run.error }),
    ...(run.output === undefined ? {} : { output: run.output }),
  };
}

function agentRunToJobRun(run: AgentRun, schedules: Map<string, TaskSchedule>, agents: Agent[]): JobRun {
  const schedule = run.scheduleId ? schedules.get(run.scheduleId) : undefined;
  return {
    id: run.id,
    jobId: schedule?.id ?? null,
    jobName: schedule?.name ?? run.label,
    kind: 'agent',
    target: agents.find((agent) => agent.id === run.agentId)?.name ?? 'Agent',
    status: run.status,
    trigger: jobRunTrigger(schedule, run.trigger),
    startedAt: run.startedAt,
    durationMs: run.durationMs ?? null,
    ...(run.error === undefined ? {} : { error: run.error }),
  };
}

/**
 * Every run of every job, newest first.
 *
 * Workflow runs and agent runs arrive as one list, so the KPI row, the heatmap, the
 * reliability table and the history all describe the same set of rows.
 */
export function mergeJobRuns(
  workflowRuns: WorkflowRun[],
  agentRuns: AgentRun[],
  schedules: TaskSchedule[],
  agents: Agent[],
): JobRun[] {
  const byId = new Map(schedules.map((schedule) => [schedule.id, schedule]));
  const runs = [
    ...workflowRuns.map((run) => workflowRunToJobRun(run, byId)),
    ...agentRuns.map((run) => agentRunToJobRun(run, byId, agents)),
  ];
  return runs.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/** One job's runs, newest first. */
export function jobRunsFor(schedule: TaskSchedule, runs: JobRun[]): JobRun[] {
  return runs.filter((run) => run.jobId === schedule.id);
}

/** A job's most recent run, or `undefined` when it has never run. */
export function jobLastRun(schedule: TaskSchedule, runs: JobRun[]): JobRun | undefined {
  return jobRunsFor(schedule, runs)[0];
}

/**
 * The last `count` runs as status dots, oldest first, padded with `null`.
 *
 * `null` is "no run in that slot", which the card draws as an empty dot — so a job that
 * has run twice does not look like one that failed twelve times.
 */
export function jobRunDots(schedule: TaskSchedule, runs: JobRun[], count: number = JOB_RUN_DOTS): (JobStatus | null)[] {
  const recent = jobRunsFor(schedule, runs)
    .slice(0, count)
    .reverse()
    .map((run) => run.status);
  const padding = Array<JobStatus | null>(Math.max(0, count - recent.length)).fill(null);
  return [...padding, ...recent];
}

/** Runs whose start falls inside `[fromMs, toMs]`. */
export function runsInWindow(runs: JobRun[], fromMs: number, toMs: number): JobRun[] {
  return runs.filter((run) => {
    const started = Date.parse(run.startedAt);
    return !Number.isNaN(started) && started >= fromMs && started <= toMs;
  });
}

/** The runs the History tab shows, after its three filters. */
export function filterRuns(runs: JobRun[], filters: JobRunFilters): JobRun[] {
  const query = filters.query.trim().toLowerCase();
  return runs.filter((run) => {
    if (filters.status !== 'all' && run.status !== filters.status) return false;
    if (filters.jobId && run.jobId !== filters.jobId) return false;
    if (!query) return true;
    return `${run.jobName} ${run.target} ${run.id}`.toLowerCase().includes(query);
  });
}

/** How many runs wear each status, for the filter chips' counts. */
export function runStatusCounts(runs: JobRun[]): Record<JobStatus, number> {
  const counts: Record<JobStatus, number> = { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0 };
  for (const run of runs) counts[run.status] += 1;
  return counts;
}

// ─── History grouping ────────────────────────────────────────────────────────

/** A local calendar day key, `YYYY-MM-DD`. */
function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dayLabel(date: Date, today: Date): string {
  if (localDayKey(date) === localDayKey(today)) return 'Today';
  // "Yesterday" is relative to *today*, not to the run's own date.
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (localDayKey(date) === localDayKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

/**
 * The History list split into days, with `Today` / `Yesterday` headers.
 *
 * Expects `runs` newest first (as `mergeJobRuns` returns them) and keeps that order.
 */
export function groupRunsByDay(runs: JobRun[], now: Date = new Date()): JobRunGroup[] {
  const groups: JobRunGroup[] = [];
  for (const run of runs) {
    const date = new Date(run.startedAt);
    const unreadable = Number.isNaN(date.getTime());
    const key = unreadable ? 'unknown' : localDayKey(date);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label: unreadable ? 'Unknown date' : dayLabel(date, now), runs: [] };
      groups.push(group);
    }
    group.runs.push(run);
  }
  return groups;
}

// ─── The upcoming-runs timeline ──────────────────────────────────────────────

/**
 * One lane per scheduled job, with the runs it will fire inside the window.
 *
 * Uses the same `nextRuns` the editor's preview rail uses, so the timeline and the
 * preview cannot disagree with each other or with the tick. Only a job the tick will
 * actually fire gets a lane: a disabled job, a manual job and an event job have none.
 *
 * `truncated` marks a lane whose cap was reached before the window ended. A
 * minute-by-minute schedule has 1,440 runs in a day, and saying so is better than drawing
 * a band that stops after three hours as though the job stopped.
 */
export function upcomingLanes(
  schedules: TaskSchedule[],
  now: Date = new Date(),
  hours: number = JOB_TIMELINE_HOURS,
): JobUpcomingLane[] {
  const from = now.getTime();
  const until = from + hours * 3_600_000;
  const lanes: JobUpcomingLane[] = [];

  for (const schedule of schedules) {
    if (!schedule.enabled) continue;
    if (scheduleTrigger(schedule) !== 'schedule') continue;
    if (!schedule.cron) continue;
    let times: number[];
    try {
      times = nextRuns(schedule.cron, JOB_TIMELINE_MAX_RUNS_PER_JOB, now)
        .map((iso) => Date.parse(iso))
        .filter((time) => time >= from && time <= until);
    } catch {
      // An expression the parser rejects can never fire; the card shows it as a custom
      // schedule and the scheduler disables it on its next pass, so it gets no lane.
      continue;
    }
    if (!times.length) continue;
    const last = times[times.length - 1] ?? from;
    lanes.push({
      jobId: schedule.id,
      jobName: schedule.name,
      times,
      truncated: times.length >= JOB_TIMELINE_MAX_RUNS_PER_JOB && last < until,
    });
  }

  return lanes;
}

/** The window every run figure covers, as epoch bounds. */
export function runWindow(now: Date, days: number = JOB_RUN_WINDOW_DAYS): { from: number; to: number } {
  const to = now.getTime();
  return { from: to - days * 86_400_000, to };
}

// ─── The figures ─────────────────────────────────────────────────────────────

/** A compact countdown: `26m`, `1h 12m`, `2d 3h`. */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return 'now';
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** The soonest next run across every job the tick will fire, as epoch ms. */
export function soonestNextRun(schedules: TaskSchedule[], now: Date = new Date()): number | null {
  const times = schedules
    .map((schedule) => jobNextRun(schedule, now))
    .filter((iso): iso is string => iso !== null)
    .map((iso) => Date.parse(iso))
    .filter((time) => !Number.isNaN(time))
    .sort((a, b) => a - b);
  return times[0] ?? null;
}

/** `in 26m`, `now`, or `null` when nothing is scheduled. */
export function nextRunLabel(schedules: TaskSchedule[], now: Date = new Date()): string | null {
  const soonest = soonestNextRun(schedules, now);
  if (soonest === null) return null;
  const remaining = soonest - now.getTime();
  return remaining <= 0 ? 'now' : `in ${formatCountdown(remaining)}`;
}

/**
 * Completed ÷ (completed + failed), or `null` when nothing finished.
 *
 * A **cancellation is excluded from the denominator**, so pressing Stop cannot flatter a
 * quality figure — and it stays in the total, so it cannot be hidden either
 * (`docs/agents.md` sets the same rule for agent runs).
 */
export function successRate(runs: JobRun[]): { rate: number | null; finished: number } {
  const completed = runs.filter((run) => run.status === 'completed').length;
  const failed = runs.filter((run) => run.status === 'failed').length;
  const finished = completed + failed;
  return { rate: finished ? (completed / finished) * 100 : null, finished };
}

/** Percentage change against a baseline, or `null` when the baseline is zero. */
function percentDelta(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

/** The window split into one bucket per day, oldest first, for the sparklines. */
function dailyBuckets(runs: JobRun[], now: Date, days: number = JOB_RUN_WINDOW_DAYS): JobRun[][] {
  const { from, to } = runWindow(now, days);
  const span = (to - from) / days;
  const buckets: JobRun[][] = Array.from({ length: days }, () => []);
  for (const run of runs) {
    const started = Date.parse(run.startedAt);
    if (Number.isNaN(started)) continue;
    const index = Math.min(days - 1, Math.max(0, Math.floor((started - from) / span)));
    buckets[index]?.push(run);
  }
  return buckets;
}

/** The current window and the equal span immediately before it. */
function windowSplit(runs: JobRun[], now: Date, days: number): { current: JobRun[]; previous: JobRun[] } {
  const { from, to } = runWindow(now, days);
  const span = to - from;
  return { current: runsInWindow(runs, from, to), previous: runsInWindow(runs, from - span, from) };
}

/** The mean of the durations that were reported, or `null` when none were. */
function meanDuration(runs: JobRun[]): { mean: number | null; measured: number } {
  const durations = runs.map((run) => run.durationMs).filter((ms): ms is number => ms !== null);
  if (!durations.length) return { mean: null, measured: 0 };
  return { mean: durations.reduce((total, ms) => total + ms, 0) / durations.length, measured: durations.length };
}

/**
 * The six figures at the top of the panel.
 *
 * Every one carries its own honesty rule: a rate with nothing finished is `—` rather than
 * `0%`, an average covers only the runs that reported a duration, and a delta needs a
 * non-zero baseline (the shared `DeltaBadge` renders `—` for a `null`).
 */
export function jobKpis(schedules: TaskSchedule[], runs: JobRun[], now: Date = new Date()): JobKpi[] {
  const { current, previous } = windowSplit(runs, now, JOB_RUN_WINDOW_DAYS);

  const active = schedules.filter((schedule) => schedule.enabled).length;
  const currentRate = successRate(current);
  const previousRate = successRate(previous);
  const currentDuration = meanDuration(current);
  const previousDuration = meanDuration(previous);
  const failedNow = current.filter((run) => run.status === 'failed').length;
  const failedBefore = previous.filter((run) => run.status === 'failed').length;
  const buckets = dailyBuckets(current, now);

  return [
    {
      id: 'active',
      // A count of rows, so `0 / 0` is a real zero rather than a missing measurement.
      value: `${active} / ${schedules.length}`,
      delta: null,
    },
    {
      id: 'runs',
      value: String(current.length),
      delta: percentDelta(current.length, previous.length),
      series: buckets.map((bucket) => bucket.length),
    },
    {
      id: 'success',
      value: currentRate.rate === null ? '—' : `${currentRate.rate.toFixed(1)}%`,
      delta:
        currentRate.rate === null || previousRate.rate === null
          ? null
          : percentDelta(currentRate.rate, previousRate.rate),
      coverage: `${currentRate.finished} of ${current.length} finished`,
      series: buckets.map((bucket) => successRate(bucket).rate ?? 0),
    },
    {
      id: 'duration',
      value: currentDuration.mean === null ? '—' : formatDuration(currentDuration.mean),
      delta:
        currentDuration.mean === null || previousDuration.mean === null
          ? null
          : percentDelta(currentDuration.mean, previousDuration.mean),
      // A run that reported no duration is left out of the average and counted here
      // instead — a figure with no measurement is not zero.
      coverage: `measured ${currentDuration.measured} of ${current.length}`,
      inverse: true,
    },
    { id: 'next', value: nextRunLabel(schedules, now) ?? '—', delta: null },
    {
      id: 'failed',
      value: String(failedNow),
      delta: percentDelta(failedNow, failedBefore),
      inverse: true,
      series: buckets.map((bucket) => bucket.filter((run) => run.status === 'failed').length),
    },
  ];
}

// ─── The rail figures ────────────────────────────────────────────────────────

export interface JobHeatmapCell {
  runs: number;
  failed: number;
}

export interface JobHeatmap {
  /** `[day][hour]`, Monday-first (`0` = Monday), matching the rail's row labels. */
  cells: JobHeatmapCell[][];
  /** The busiest cell's run count, for scaling the fill. */
  max: number;
  /** How many runs the map covers. */
  total: number;
}

/** Runs by weekday × hour over the window, Monday-first. */
export function runHeatmap(runs: JobRun[], now: Date = new Date()): JobHeatmap {
  const { from, to } = runWindow(now, JOB_RUN_WINDOW_DAYS);
  const cells: JobHeatmapCell[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => ({ runs: 0, failed: 0 })),
  );
  let total = 0;
  for (const run of runsInWindow(runs, from, to)) {
    const date = new Date(run.startedAt);
    if (Number.isNaN(date.getTime())) continue;
    // `getDay()` is Sunday-first; the rail's rows are Monday-first.
    const day = (date.getDay() + 6) % 7;
    const cell = cells[day]?.[date.getHours()];
    if (!cell) continue;
    cell.runs += 1;
    if (run.status === 'failed') cell.failed += 1;
    total += 1;
  }
  const max = Math.max(1, ...cells.flat().map((cell) => cell.runs));
  return { cells, max, total };
}

export interface JobReliabilityRow {
  jobId: string;
  name: string;
  runs: number;
  /** `null` when nothing finished — never `0%`, which would read as "all of them failed". */
  successRate: number | null;
}

/** Per-job reliability, busiest first. A job that has never run is left out. */
export function jobReliability(schedules: TaskSchedule[], runs: JobRun[]): JobReliabilityRow[] {
  return schedules
    .map((schedule) => {
      const jobRuns = jobRunsFor(schedule, runs);
      return {
        jobId: schedule.id,
        name: schedule.name,
        runs: jobRuns.length,
        successRate: successRate(jobRuns).rate,
      };
    })
    .filter((row) => row.runs > 0)
    .sort((a, b) => b.runs - a.runs);
}

// ─── Tabs ────────────────────────────────────────────────────────────────────

/** The jobs a tab lists. History has no jobs of its own, so it lists none. */
export function jobsForTab(schedules: TaskSchedule[], tab: JobsTab): TaskSchedule[] {
  const trigger = JOB_TABS.find((entry) => entry.id === tab)?.trigger;
  if (!trigger) return [];
  return schedules.filter((schedule) => scheduleTrigger(schedule) === trigger);
}

/** The badge on each tab: a job count per trigger, and the run count for History. */
export function jobTabCounts(schedules: TaskSchedule[], runCount: number): Record<JobsTab, number> {
  const counts: Record<JobsTab, number> = { schedule: 0, event: 0, manual: 0, history: runCount };
  for (const schedule of schedules) counts[scheduleTrigger(schedule)] += 1;
  return counts;
}
