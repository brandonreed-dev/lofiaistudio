import { Router } from 'express';
import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';
import { parseCron } from '../../scheduler/cronParser.js';
import { agentRepository, taskScheduleRepository, workflowRepository } from '../../services/repositories/index.js';
import { runAgentTask } from '../../services/agents/agentTaskRunner.js';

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
  adapterRegistry: AdapterRegistry;
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
}

export function createTaskSchedulesRouter(deps: TaskSchedulesRouterDeps): Router {
  const router = Router();
  const { respond, fail, now, createCrudRoutes } = createApiRouteHelpers(router);
  const { adapterRegistry, runWorkflow } = deps;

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

      /**
       * A schedule runs its agent when it names one.
       *
       * `TaskSchedule.agentId` used to be stored and never consulted — the field
       * was editable in the drawer and the scheduler ignored it — so an "agent on a
       * schedule" was a setting with no effect. Running the agent here (and in the
       * cron tick) is what makes the Agents panel's "On a schedule" trigger real.
       */
      const agent = task.agentId ? agentRepository.list().find((entry) => entry.id === task.agentId) : undefined;
      if (agent) {
        const result = await runAgentTask(
          { adapterRegistry },
          { agent, prompt: task.name, trigger: 'schedule', scheduleId: task.id },
        );
        taskScheduleRepository.update(task.id, {
          lastRunAt: result.run.completedAt ?? result.run.startedAt,
          lastStatus: result.run.status === 'completed' ? 'completed' : 'failed',
          updatedAt: now(),
        });
        return respond(res, result, 201);
      }

      if (!task.workflowId) {
        return fail(res, `Task ${task.id} has neither an agentId nor a workflowId`, 400);
      }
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
