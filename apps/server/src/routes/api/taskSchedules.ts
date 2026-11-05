import { Router } from 'express';
import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import {
  isJobEventType,
  isTaskScheduleTrigger,
  projectAttributionProblem,
  scheduleTrigger,
  TASK_SCHEDULE_TRIGGERS,
} from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { createApiRouteHelpers } from './context.js';
import { parseCron } from '../../scheduler/cronParser.js';
import { taskScheduleRepository } from '../../services/repositories/index.js';
import { runSchedule, ScheduleRunError } from '../../services/jobs/runSchedule.js';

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
  const { respond, fail, createCrudRoutes } = createApiRouteHelpers(router);
  const { adapterRegistry, runWorkflow } = deps;

  /**
   * Refuse to store a job the scheduler could not act on.
   *
   * Three rules, each rejecting something that would leave a job that silently never
   * runs or never appears:
   *
   *  - **The cron expression must parse.** The next run is computed from it, so an
   *    expression that does not parse leaves a task that can never fire. The scheduler
   *    still guards its own tick, for data written before this check existed.
   *  - **The trigger must be one of the three.** A row whose trigger matches no tab
   *    vanishes from the Jobs panel entirely.
   *  - **An event-triggered job must name a known event.** Without one it could never
   *    fire — the setting-with-no-effect `docs/agents.md` documents for `agentId`.
   *
   * The event/trigger pairing is deliberately enforced in one direction only. Requiring
   * a non-event job to carry *no* event would make flipping the trigger impossible with a
   * partial write, because a PUT merges (`{ ...existing, ...patch }`) and cannot delete a
   * field. So an event left behind by such a flip is allowed, and inert: the panel reads
   * `event` only when the trigger is `'event'`.
   */
  createCrudRoutes<TaskSchedule>('/', 'taskSchedules', (body, existing) => {
    const attribution = projectAttributionProblem(body);
    if (attribution) return attribution;

    // The row this write would produce, so a partial patch is judged against the record
    // it would create rather than against the payload alone.
    const merged = { ...existing, ...body } as Partial<TaskSchedule>;

    if (merged.trigger !== undefined && !isTaskScheduleTrigger(merged.trigger)) {
      return `trigger must be one of: ${TASK_SCHEDULE_TRIGGERS.join(', ')}`;
    }
    if (scheduleTrigger(merged) === 'event' && merged.event === undefined) {
      return 'an event-triggered job must name an event';
    }
    if (merged.event !== undefined && !isJobEventType(merged.event)) {
      return `unknown job event: ${String(merged.event)}`;
    }

    const cron = merged.cron;
    if (cron === undefined) return undefined;
    if (typeof cron !== 'string') return 'cron must be a string';
    try {
      parseCron(cron);
      return undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });

  /**
   * Run a task now.
   *
   * The work itself is `runSchedule`, which the cron tick and the job-event dispatcher also call —
   * this route is the HTTP surface for it, not a second implementation. It used to hold the only
   * copy, which meant the tick reached it by POSTing to the server's own address.
   */
  router.post('/:id/run', async (req, res) => {
    try {
      const task = taskScheduleRepository.list().find((entry) => entry.id === req.params.id);
      if (!task) return fail(res, `Task not found: ${req.params.id}`, 404);

      const result = await runSchedule({ adapterRegistry, runWorkflow }, task, req.body?.input);
      respond(res, result, 201);
    } catch (error) {
      // A job that cannot be run says so with its own status; anything else is a 500.
      if (error instanceof ScheduleRunError) return fail(res, error.message, error.status);
      fail(res, error);
    }
  });

  return router;
}
