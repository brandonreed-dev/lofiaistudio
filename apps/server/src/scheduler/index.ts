import { computeNextRunAt } from './cronParser.js';
import { dueSchedules } from './dueSchedules.js';
import { selfOrigin } from '../services/selfOrigin.js';
import { taskScheduleRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('scheduler');

export function startTaskScheduler(port: string | number) {
  const runDueTasks = async () => {
    // Which jobs are due is a rule, not a detail of this timer, so it lives in
    // `dueSchedules` where it can be unit-tested: a job must be enabled, carry a cron
    // expression, name a workflow or an agent, be a *cron* trigger — a manual job waits
    // for Run now and an event job waits for the dispatcher — and have reached its stored
    // next run.
    const due = dueSchedules(taskScheduleRepository.list());

    for (const task of due) {
      let nextRunAt: string;
      try {
        nextRunAt = computeNextRunAt(task.cron);
      } catch (error) {
        // A stored schedule this parser rejects can never fire, and leaving it due would
        // run the workflow every tick. Disable it and say why: the task list shows it as
        // off, and the log names the expression.
        log.error({ err: error }, `Disabling task with an unsupported schedule: ${task.name}`);
        taskScheduleRepository.update(task.id, { enabled: false, updatedAt: new Date().toISOString() });
        continue;
      }

      taskScheduleRepository.update(task.id, {
        nextRunAt,
        updatedAt: new Date().toISOString(),
      });

      try {
        await fetch(`${selfOrigin(port)}/api/taskSchedules/${task.id}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ input: { scheduled: true } }),
        });
      } catch (error) {
        log.error({ err: error }, `Scheduled task failed: ${task.name}`);
      }
    }
  };

  const id = setInterval(runDueTasks, 60_000);
  void runDueTasks();
  return () => clearInterval(id);
}
