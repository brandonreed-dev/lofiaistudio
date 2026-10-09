import type { TaskSchedule } from '@lofiaistudio/shared';
import { computeNextRunAt } from './cronParser.js';
import { selfOrigin } from '../services/selfOrigin.js';
import { taskRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('scheduler');

export function startTaskScheduler(port: string | number) {
  const runDueTasks = async () => {
    const tasks = taskRepository.list();
    const due = tasks.filter(
      (task) => task.enabled && task.workflowId && task.nextRunAt && Date.parse(task.nextRunAt) <= Date.now()
    );

    for (const task of due) {
      taskRepository.update(task.id, {
        nextRunAt: computeNextRunAt(task.cron),
        updatedAt: new Date().toISOString(),
      });

      try {
        await fetch(`${selfOrigin(port)}/api/tasks/${task.id}/run`, {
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
