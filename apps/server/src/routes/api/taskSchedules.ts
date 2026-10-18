import { Router } from 'express';
import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { parseCron } from '../../scheduler/cronParser.js';
import { taskScheduleRepository, workflowRepository } from '../../services/repositories/index.js';

/**
 * Scheduled-task (job) CRUD + one-off execution.
 *
 * Mounted at `/taskSchedules`, so the public paths are `GET/POST /taskSchedules`,
 * `GET/PUT/DELETE /taskSchedules/:id`, and `POST /taskSchedules/:id/run`.
 *
 * The collection is `taskSchedules`, not `tasks`: the `tasks` domain is the Kanban
 * board (see `docs/tasks-board.md`), and migration 0001 moved these rows over.
 */

export interface TaskSchedulesRouterDeps {
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

export function createTaskSchedulesRouter(deps: TaskSchedulesRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  /**
   * Refuse to store a schedule the scheduler cannot read.
   *
   * The next run is computed from this string, so an expression that does not parse
   * leaves a task that can never fire — better to reject the write and say why. The
   * scheduler still guards its own tick, for data written before this check existed.
   */
  createCrudRoutes<TaskSchedule>('/', 'taskSchedules', (body, existing) => {
    const cron = 'cron' in body ? body.cron : existing?.cron;
    if (cron === undefined) return undefined;
    if (typeof cron !== 'string') return 'cron must be a string';
    try {
      parseCron(cron);
      return undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });

  // Run a task's underlying workflow now
  router.post('/:id/run', async (req, res) => {
    try {
      const task = taskScheduleRepository.list().find((entry) => entry.id === req.params.id);
      if (!task) return fail(res, `Task not found: ${req.params.id}`, 404);
      if (!task.workflowId) return fail(res, `Task ${task.id} has no workflowId`, 400);
      const workflow = workflowRepository.list().find((entry) => entry.id === task.workflowId);
      if (!workflow) return fail(res, `Workflow not found for task: ${task.workflowId}`, 404);
      const run = await runWorkflow(workflow, 'task', { taskId: task.id, ...(req.body?.input ?? {}) });
      taskScheduleRepository.update(task.id, {
        lastRunAt: run.completedAt ?? run.startedAt,
        lastStatus: run.status,
        updatedAt: now(),
      });
      respond(res, run, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
