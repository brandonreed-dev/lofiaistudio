import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRun, TaskSchedule, Workflow, WorkflowRun } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The **one** run path for a job.
 *
 * The cron tick, `POST /api/taskSchedules/:id/run` and the job-event dispatcher all call this, so
 * what it decides here is what happens everywhere: which target runs, what trigger is recorded,
 * and how the row is stamped afterwards. Three behaviours are worth more than the rest:
 *
 * - a job that names an **agent** runs the agent (the field used to be stored and ignored);
 * - the recorded trigger is the **job's own** — *Run now* on a manual job must not record a
 *   scheduled run;
 * - `lastRunAt` prefers `completedAt`, so the panel shows when a run finished.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-run-schedule-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

/** The agent runner is the boundary this module delegates to; its own suite owns its rules. */
const runAgentTask = vi.hoisted(() => vi.fn());
vi.mock('../agents/agentTaskRunner.js', () => ({ runAgentTask }));

const { runSchedule, ScheduleRunError } = await import('./runSchedule.js');
const { agentRepository, taskScheduleRepository, workflowRepository } = await import('../repositories/index.js');

let runWorkflow: ReturnType<typeof vi.fn>;

/** A completed agent run, as the recorder would have left it. */
function agentRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'run-1',
    agentId: 'agent-1',
    label: 'Nightly summary',
    trigger: 'schedule',
    status: 'completed',
    modelId: 'gemma',
    startedAt: '2026-11-06T10:00:00.000Z',
    completedAt: '2026-11-06T10:00:09.000Z',
    durationMs: 9_000,
    ...overrides,
  } as AgentRun;
}

function task(overrides: Partial<TaskSchedule> & { id: string }): TaskSchedule {
  return {
    name: 'Nightly summary',
    enabled: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  } as TaskSchedule;
}

const registry = {} as AdapterRegistry;

beforeAll(() => {
  workflowRepository.add({ id: 'wf-1', name: 'Nightly render' } as Workflow);
});

beforeEach(() => {
  runAgentTask.mockReset();
  taskScheduleRepository.replace([]);
  agentRepository.replace([{ id: 'agent-1', name: 'JAYNE' } as never]);
  runWorkflow = vi.fn(
    async (): Promise<WorkflowRun> =>
      ({
        id: 'wrun',
        status: 'completed',
        startedAt: '2026-11-06T09:00:00.000Z',
        completedAt: '2026-11-06T09:00:30.000Z',
      }) as WorkflowRun,
  );
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

describe('runSchedule', () => {
  it('runs the agent a job names, and stamps the row from the run', async () => {
    const job = task({ id: 'job-agent', agentId: 'agent-1' });
    taskScheduleRepository.add(job);
    runAgentTask.mockResolvedValue({ run: agentRun(), reply: 'done', toolsEnabled: false });

    const result = await runSchedule({ adapterRegistry: registry, runWorkflow, now: () => 'stamped' }, job);

    expect(runAgentTask).toHaveBeenCalledWith(
      { adapterRegistry: registry },
      expect.objectContaining({ prompt: 'Nightly summary', scheduleId: 'job-agent', trigger: 'schedule' }),
    );
    expect(result).toMatchObject({ reply: 'done' });
    expect(taskScheduleRepository.list()[0]).toMatchObject({
      lastRunAt: '2026-11-06T10:00:09.000Z',
      lastStatus: 'completed',
      updatedAt: 'stamped',
    });
  });

  it('records a manual run as manual, not as scheduled', async () => {
    // The job's own trigger decides; a hard-coded `'schedule'` made *Run now* look scheduled.
    const job = task({ id: 'job-manual', agentId: 'agent-1', trigger: 'manual' });
    taskScheduleRepository.add(job);
    runAgentTask.mockResolvedValue({ run: agentRun({ trigger: 'manual' }), reply: 'ok', toolsEnabled: false });

    await runSchedule({ adapterRegistry: registry, runWorkflow }, job);

    expect(runAgentTask.mock.calls[0]?.[1]).toMatchObject({ trigger: 'manual' });
  });

  it('stamps a failed agent run as failed, using the start time it has', async () => {
    const job = task({ id: 'job-fail', agentId: 'agent-1' });
    taskScheduleRepository.add(job);
    runAgentTask.mockResolvedValue({
      run: agentRun({ status: 'failed', completedAt: undefined, error: 'boom' }),
      reply: '',
      toolsEnabled: false,
    });

    await runSchedule({ adapterRegistry: registry, runWorkflow }, job);

    // The fallback matters: a failed run has no `completedAt`.
    expect(taskScheduleRepository.list()[0]).toMatchObject({
      lastStatus: 'failed',
      lastRunAt: '2026-11-06T10:00:00.000Z',
    });
  });

  it('runs the workflow a job names, and passes the job id into the run input', async () => {
    const job = task({ id: 'job-wf', workflowId: 'wf-1' });
    taskScheduleRepository.add(job);

    const result = await runSchedule({ adapterRegistry: registry, runWorkflow }, job, { extra: 'x' });

    expect(runWorkflow).toHaveBeenCalledWith(expect.objectContaining({ id: 'wf-1' }), 'task', {
      taskId: 'job-wf',
      extra: 'x',
    });
    expect(result).toMatchObject({ id: 'wrun' });
    expect(taskScheduleRepository.list()[0]).toMatchObject({
      lastStatus: 'completed',
      lastRunAt: '2026-11-06T09:00:30.000Z',
    });
  });

  it('falls back to the start time for a workflow run still in flight', async () => {
    const job = task({ id: 'job-running', workflowId: 'wf-1' });
    taskScheduleRepository.add(job);
    runWorkflow.mockResolvedValue({
      id: 'wrun',
      status: 'running',
      startedAt: '2026-11-06T09:00:00.000Z',
    } as WorkflowRun);

    await runSchedule({ adapterRegistry: registry, runWorkflow }, job);

    expect(taskScheduleRepository.list()[0]).toMatchObject({ lastRunAt: '2026-11-06T09:00:00.000Z' });
  });

  it('refuses a job that names neither an agent nor a workflow, with a 400', async () => {
    const job = task({ id: 'job-empty' });
    taskScheduleRepository.add(job);

    const error = await runSchedule({ adapterRegistry: registry, runWorkflow }, job).catch((caught) => caught);

    expect(error).toBeInstanceOf(ScheduleRunError);
    expect(error.status).toBe(400);
    expect(error.message).toContain('neither an agentId nor a workflowId');
  });

  it('refuses a job whose workflow is gone, with a 404', async () => {
    const job = task({ id: 'job-dangling', workflowId: 'wf-deleted' });
    taskScheduleRepository.add(job);

    const error = await runSchedule({ adapterRegistry: registry, runWorkflow }, job).catch((caught) => caught);

    expect(error).toBeInstanceOf(ScheduleRunError);
    expect(error.status).toBe(404);
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('runs the workflow when the named agent no longer exists', async () => {
    // An agent id pointing at a deleted row must not strand a job that also names a workflow.
    const job = task({ id: 'job-both', agentId: 'agent-deleted', workflowId: 'wf-1' });
    taskScheduleRepository.add(job);

    await runSchedule({ adapterRegistry: registry, runWorkflow }, job);

    expect(runAgentTask).not.toHaveBeenCalled();
    expect(runWorkflow).toHaveBeenCalled();
  });
});
