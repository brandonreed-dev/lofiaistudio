/**
 * How a Studio job is started.
 *
 * Three triggers, and each is a different thing:
 *  - `'schedule'` — a cron expression the scheduler's tick fires.
 *  - `'event'` — a `JobEventType` the dispatcher fires when something happens.
 *  - `'manual'` — nothing fires it; it waits for *Run now*.
 *
 * Shared because three readers must agree: the cron tick (which must never fire a manual
 * or event job), the `taskSchedules` validator, and the Jobs panel's tab strip. A trigger
 * the panel cannot place is a job that vanishes from the list — the failure
 * `docs/tasks-board.md` avoids by sharing `TASK_STATUSES`.
 */

export type TaskScheduleTrigger = 'schedule' | 'event' | 'manual';

/** The triggers, in display order. */
export const TASK_SCHEDULE_TRIGGERS: readonly TaskScheduleTrigger[] = ['schedule', 'event', 'manual'];

/** True when `value` is one of the three triggers. */
export function isTaskScheduleTrigger(value: unknown): value is TaskScheduleTrigger {
  return typeof value === 'string' && (TASK_SCHEDULE_TRIGGERS as readonly string[]).includes(value);
}

/**
 * The trigger a stored row actually carries.
 *
 * **An absent trigger means `'schedule'`**, because that is what every row written before
 * the field existed is — a cron schedule.
 *
 * An unrecognised value is treated the same way rather than being passed through: a row
 * whose trigger matches no tab would disappear from the panel entirely, and "a partial
 * row is a valid row" (`docs/agents.md`). Falling back to `'schedule'` shows it in the
 * only tab that can act on it, where the invalid expression is visible.
 */
export function scheduleTrigger(schedule: { trigger?: TaskScheduleTrigger }): TaskScheduleTrigger {
  return isTaskScheduleTrigger(schedule.trigger) ? schedule.trigger : 'schedule';
}
