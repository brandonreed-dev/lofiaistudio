import type { JobEventType, TaskSchedule } from '@lofiaistudio/shared';
import { scheduleTrigger } from '@lofiaistudio/shared';
import { createLogger } from '../logger.js';
import { taskScheduleRepository } from '../repositories/index.js';
import { JobEventLedger, withEventOrigin, type JobEvent } from './eventLedger.js';
import { runSchedule, type RunScheduleDeps } from './runSchedule.js';

const log = createLogger('job-events');

/**
 * The job-event dispatcher: the thing that makes `trigger: 'event'` mean something.
 *
 * A source calls {@link JobEventDispatcher.dispatch} when something happens, and every enabled job
 * that listens for that event runs. The three guards in `eventLedger` are what stop the dispatcher
 * from firing a job for the event its own run just caused — without them, "a workflow run fails →
 * run a workflow" is a fork bomb, and that is the *example* the feature exists for.
 *
 * A dispatched run is **fire-and-forget**. The caller is usually a workflow runner finishing, an
 * agent recorder closing a row, or an HTTP request; none of them should wait minutes for the job
 * they caused to finish. The returned ids say what was started, and every failure is logged here
 * rather than thrown at the emitter.
 */

/**
 * The jobs that listen for `type`.
 *
 * Pure, so the matching rule is testable: an **enabled** job, whose trigger is `'event'`, whose
 * event is this one, and which names something to run. A job with no target could never run — the
 * run route answers it with a 400 — so it is not dispatched to.
 */
export function matchingEventSchedules(tasks: TaskSchedule[], type: JobEventType): TaskSchedule[] {
  return tasks.filter(
    (task) =>
      task.enabled &&
      scheduleTrigger(task) === 'event' &&
      task.event === type &&
      Boolean(task.workflowId || task.agentId),
  );
}

export interface JobEventDispatcherDeps extends RunScheduleDeps {
  /** Shared across dispatches, so a cooldown is a cooldown. Injectable for tests. */
  ledger?: JobEventLedger;
}

export interface JobEventDispatcher {
  /** Fire every job that listens for `event`; resolves with the ids that were started. */
  dispatch: (event: JobEvent) => Promise<string[]>;
  ledger: JobEventLedger;
}

export function createJobEventDispatcher(deps: JobEventDispatcherDeps): JobEventDispatcher {
  const ledger = deps.ledger ?? new JobEventLedger();

  return {
    ledger,

    async dispatch(event) {
      const tasks = matchingEventSchedules(taskScheduleRepository.list(), event.type);
      const fired: string[] = [];

      for (const task of tasks) {
        const admission = ledger.admit(task.id, event);
        if (!admission.allowed || !admission.origin) {
          // Logged rather than silent: a job that *looks* wired up but is being skipped for a
          // reason (its own event, a cooldown, a chain that is too deep) is worth knowing about.
          log.warn(`Skipped job "${task.name}" for ${event.type}: ${admission.reason}`);
          continue;
        }

        // The cooldown starts when the run starts, not when it ends: it bounds how often a job is
        // *asked* to run, which is the thing a storm would do.
        ledger.record(task.id);
        fired.push(task.id);

        void withEventOrigin(admission.origin, async () => {
          try {
            await runSchedule(deps, task, event.payload);
          } catch (error) {
            log.error({ err: error }, `Job "${task.name}" failed on ${event.type}`);
          }
        });
      }

      return fired;
    },
  };
}
