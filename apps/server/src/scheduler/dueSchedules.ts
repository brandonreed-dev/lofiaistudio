import type { TaskSchedule } from '@lofiaistudio/shared';
import { scheduleTrigger } from '@lofiaistudio/shared';

/**
 * The schedules the cron tick should fire right now.
 *
 * A job is due when it is **enabled**, carries a **cron expression**, names something to
 * run (a workflow or an agent), is a **cron** trigger, and its stored `nextRunAt` has
 * arrived.
 *
 * Two of those conditions are load-bearing:
 *
 *  - **The trigger must be `'schedule'`.** A `'manual'` job waits for *Run now* and an
 *    `'event'` job waits for the dispatcher; firing either here would run it on a
 *    schedule nobody asked for. An absent trigger reads as `'schedule'`, which is what
 *    every row written before the field existed is.
 *  - **A cron expression must be present.** A job with no expression can never be
 *    scheduled, and `computeNextRunAt` throws on one — so it is filtered out here rather
 *    than left for the caller to catch. (`TaskSchedule.cron` is optional for exactly this
 *    reason: a manual job has no schedule.)
 *
 * Pure, and therefore unit-tested. It used to be a filter inline in
 * `startTaskScheduler`, where the only way to check it was to advance a 60-second timer
 * and watch `fetch`.
 */
export type DueSchedule = TaskSchedule & { cron: string };

function isDue(task: TaskSchedule, at: number): task is DueSchedule {
  return (
    task.enabled &&
    scheduleTrigger(task) === 'schedule' &&
    typeof task.cron === 'string' &&
    task.cron.trim() !== '' &&
    Boolean(task.workflowId || task.agentId) &&
    typeof task.nextRunAt === 'string' &&
    // A `nextRunAt` that cannot be parsed is not due: `NaN <= at` is false, so a
    // malformed timestamp fails closed rather than firing every tick.
    Date.parse(task.nextRunAt) <= at
  );
}

/** The jobs whose next run has arrived, narrowed so `cron` is known to be a string. */
export function dueSchedules(tasks: TaskSchedule[], now: Date = new Date()): DueSchedule[] {
  const at = now.getTime();
  return tasks.filter((task) => isDue(task, at));
}
