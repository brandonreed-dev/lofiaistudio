import type { TaskSchedule } from '@lofiaistudio/shared';
import { computeNextRunAt } from './cronParser.js';
import { selfOrigin } from '../services/selfOrigin.js';
import { taskScheduleRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('scheduler');

export function startTaskScheduler(port: string | number) {
  const runDueTasks = async () => {
    const tasks = taskScheduleRepository.list();
    // A due task is one that can actually fire: a workflow to run, or an agent to
    // run. `agentId` used to be ignored here, so an "agent on a schedule" never
    // ran — the run route handles both shapes now.
    const due = tasks.filter(
      (task) =>
        task.enabled && (task.workflowId || task.agentId) && task.nextRunAt && Date.parse(task.nextRunAt) <= Date.now(),
    );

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
