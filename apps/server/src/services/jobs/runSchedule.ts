import type { TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import { scheduleTrigger } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { runAgentTask, type AgentTaskResult } from '../agents/agentTaskRunner.js';
import { agentRepository, taskScheduleRepository, workflowRepository } from '../repositories/index.js';

/**
 * Run one job, whichever kind it is, and stamp the outcome on the row.
 *
 * The **one** run path. The cron tick, `POST /api/taskSchedules/:id/run` and the job-event
 * dispatcher all call this, so a job's `lastRunAt`/`lastStatus` are written the same way whichever
 * started it — and a fix here is a fix in all three. It used to be inline in the run route, which
 * meant the tick could only reach it by making an HTTP call to the server's own address.
 */

export interface RunScheduleDeps {
  adapterRegistry: AdapterRegistry;
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
  /** Injectable so a test can pin the stamp. */
  now?: () => string;
}

/** A job that cannot be run, carrying the HTTP status the route should answer with. */
export class ScheduleRunError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ScheduleRunError';
  }
}

export async function runSchedule(
  deps: RunScheduleDeps,
  task: TaskSchedule,
  input?: Record<string, unknown>,
): Promise<WorkflowRun | AgentTaskResult> {
  const stamp = deps.now ?? (() => new Date().toISOString());

  /**
   * A job that names an agent runs the agent.
   *
   * `TaskSchedule.agentId` used to be stored and never consulted — the field was editable in the
   * drawer and the scheduler ignored it — so an "agent on a schedule" was a setting with no effect.
   */
  const agent = task.agentId ? agentRepository.list().find((entry) => entry.id === task.agentId) : undefined;
  if (agent) {
    const result = await runAgentTask(
      { adapterRegistry: deps.adapterRegistry },
      {
        agent,
        prompt: task.name,
        /**
         * The job's own trigger, not a hard-coded `'schedule'`.
         *
         * It used to be `'schedule'` for every agent job, so *Run now* on a manual job recorded a
         * scheduled run. `AgentRunTrigger` has no `'event'` member, so an event-dispatched agent run
         * records `'schedule'` — and the panel does not read this field anyway: it derives the
         * trigger from the job.
         */
        trigger: scheduleTrigger(task) === 'manual' ? 'manual' : 'schedule',
        scheduleId: task.id,
      },
    );
    taskScheduleRepository.update(task.id, {
      lastRunAt: result.run.completedAt ?? result.run.startedAt,
      lastStatus: result.run.status === 'completed' ? 'completed' : 'failed',
      updatedAt: stamp(),
    });
    return result;
  }

  if (!task.workflowId) {
    throw new ScheduleRunError(`Task ${task.id} has neither an agentId nor a workflowId`, 400);
  }
  const workflow = workflowRepository.list().find((entry) => entry.id === task.workflowId);
  if (!workflow) throw new ScheduleRunError(`Workflow not found for task: ${task.workflowId}`, 404);

  const run = await deps.runWorkflow(workflow, 'task', { taskId: task.id, ...input });
  taskScheduleRepository.update(task.id, {
    // `completedAt` is preferred, so the panel shows when the run finished rather than when it
    // started — and a run still in flight falls back to its start time.
    lastRunAt: run.completedAt ?? run.startedAt,
    lastStatus: run.status,
    updatedAt: stamp(),
  });
  return run;
}
