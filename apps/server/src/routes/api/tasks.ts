import { Router } from 'express';
import { dbOperations } from '../../db/index.js';
import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';

/**
 * Scheduled-task CRUD + one-off execution.
 *
 * Mounted at `/tasks`, so the public paths are `GET/POST /tasks`,
 * `GET/PUT/DELETE /tasks/:id`, and `POST /tasks/:id/run`.
 */

export interface TasksRouterDeps {
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

export function createTasksRouter(deps: TasksRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, createCrudRoutes } = createApiRouteHelpers(router);
  const { runWorkflow } = deps;

  createCrudRoutes<TaskSchedule>('/', 'tasks');

  // Run a task's underlying workflow now
  router.post('/:id/run', async (req, res) => {
    try {
      const task = dbOperations.getCollection<TaskSchedule>('tasks').find((entry) => entry.id === req.params.id);
      if (!task) return fail(res, `Task not found: ${req.params.id}`, 404);
      if (!task.workflowId) return fail(res, `Task ${task.id} has no workflowId`, 400);
      const workflow = dbOperations.getCollection<Workflow>('workflows').find((entry) => entry.id === task.workflowId);
      if (!workflow) return fail(res, `Workflow not found for task: ${task.workflowId}`, 404);
      const run = await runWorkflow(workflow, 'task', { taskId: task.id, ...(req.body?.input ?? {}) });
      dbOperations.updateInCollection<TaskSchedule>('tasks', task.id, {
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
