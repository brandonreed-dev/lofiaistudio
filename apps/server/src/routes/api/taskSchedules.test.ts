import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { TaskSchedule } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the scheduled-task routes.
 *
 * Two things beyond plain CRUD, and both are the reason this file is worth testing:
 * a validator that refuses to store a cron the scheduler cannot read, and a
 * `POST /:id/run` that resolves a task to its workflow and records the outcome.
 *
 * It was at 20.8% — 53 uncovered lines.
 */
let createTaskSchedulesRouter: typeof import('./taskSchedules.js').createTaskSchedulesRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** What `runWorkflow` returns; each test can override the resolved value. */
const runWorkflow = vi.fn(async () => ({
  id: 'run-1',
  workflowId: 'w1',
  workflowName: 'Nightly',
  status: 'completed',
  trigger: 'task',
  startedAt: '2026-01-01T00:00:00.000Z',
  completedAt: '2026-01-01T00:05:00.000Z',
}));

/**
 * A registry with one chat-capable model and no Ollama.
 *
 * No Ollama means an agent schedule runs *without* its tools — which is the
 * honest outcome on this fake, and the reason the response carries `toolsEnabled`.
 */
const chat = vi.fn(async () => 'agent reply');
const adapterRegistry = {
  findModel: vi.fn(async () => ({ adapter: { chat }, model: { id: 'gemma4:e4b', runtime: 'llama-cpp' } })),
  get: () => undefined,
};

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-task-schedules-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createTaskSchedulesRouter } = await import('./taskSchedules.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use(
    '/api/taskSchedules',
    createTaskSchedulesRouter({ adapterRegistry: adapterRegistry as never, runWorkflow: runWorkflow as never }),
  );

  // Seeded once: `add` appends, so doing this per test would duplicate the rows.
  repos.workflowRepository.add({ id: 'w-run', name: 'Runnable', project: '' } as never);
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Creates a task and returns the stored record. */
async function createTask(body: Record<string, unknown>): Promise<TaskSchedule> {
  const res = await apiRequest(app).post('/api/taskSchedules').send(body).expect(201);
  return res.body.data as TaskSchedule;
}

describe('project attribution validation', () => {
  it('refuses an attribution field that is not a string', async () => {
    // The panel filters by these, so a number where an id belongs would sort into a bucket nobody can see.
    const res = await apiRequest(app)
      .post('/api/taskSchedules')
      .send({ id: 't-bad', name: 'Bad', projectId: 42 })
      .expect(400);

    expect(res.body.error).toBe('projectId must be a string');
  });

  it('refuses a scope that is neither global nor project', async () => {
    const res = await apiRequest(app)
      .post('/api/taskSchedules')
      .send({ id: 't-bad-scope', name: 'Bad', scope: 'everyone' })
      .expect(400);

    expect(res.body.error).toContain("scope must be 'global' or 'project'");
  });
});

describe('task cron validation', () => {
  it('stores a schedule the scheduler can read', async () => {
    expect(await createTask({ id: 't-ok', name: 'Nightly', cron: '5 4 * * *' })).toMatchObject({
      id: 't-ok',
      cron: '5 4 * * *',
    });
  });

  it('refuses an expression that does not parse, and says why', async () => {
    // A stored-but-unreadable cron leaves a task that can never fire, so the write
    // is rejected rather than accepted and left to rot.
    const res = await apiRequest(app).post('/api/taskSchedules').send({ name: 'Broken', cron: 'nope' }).expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toContain('expected 5 fields');
  });

  it('refuses an empty expression', async () => {
    const res = await apiRequest(app).post('/api/taskSchedules').send({ name: 'Empty', cron: '' }).expect(400);

    expect(res.body.error).toContain('empty');
  });

  it('refuses a cron that is not a string', async () => {
    const res = await apiRequest(app).post('/api/taskSchedules').send({ name: 'Wrong', cron: 5 }).expect(400);

    expect(res.body.error).toBe('cron must be a string');
  });

  it('allows a task with no cron at all', async () => {
    // Manual-only tasks have no schedule; the validator steps aside for them.
    expect(await createTask({ id: 't-manual', name: 'Manual' })).toMatchObject({ id: 't-manual' });
  });

  it('validates an updated cron', async () => {
    await createTask({ id: 't-edit', name: 'Editable', cron: '5 4 * * *' });

    await apiRequest(app).put('/api/taskSchedules/t-edit').send({ cron: 'bad' }).expect(400);
    // The stored value is untouched.
    const list = await apiRequest(app).get('/api/taskSchedules').expect(200);
    expect((list.body.data as TaskSchedule[]).find((task) => task.id === 't-edit')?.cron).toBe('5 4 * * *');
  });

  it('checks the existing cron when an update does not carry one', async () => {
    // Renaming a task must not re-validate anything, but it does have to fall back to
    // the stored cron rather than treating the absence as "no cron".
    await createTask({ id: 't-rename', name: 'Before', cron: '5 4 * * *' });

    const res = await apiRequest(app).put('/api/taskSchedules/t-rename').send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ name: 'After', cron: '5 4 * * *' });
  });
});

describe('task trigger validation', () => {
  it('stores each of the three triggers', async () => {
    expect(
      await createTask({ id: 'tr-sched', name: 'Scheduled', trigger: 'schedule', cron: '5 4 * * *' }),
    ).toMatchObject({ trigger: 'schedule' });
    // A manual job has no schedule at all, which is why `cron` is optional.
    expect(await createTask({ id: 'tr-manual', name: 'Manual', trigger: 'manual' })).toMatchObject({
      trigger: 'manual',
    });
    expect(
      await createTask({ id: 'tr-event', name: 'Event', trigger: 'event', event: 'webhook.received' }),
    ).toMatchObject({ trigger: 'event', event: 'webhook.received' });
  });

  it('refuses a trigger outside the union', async () => {
    // A row whose trigger matches no tab vanishes from the panel entirely.
    const res = await apiRequest(app).post('/api/taskSchedules').send({ name: 'Odd', trigger: 'cron' }).expect(400);

    expect(res.body.error).toContain('trigger must be one of');
  });

  it('refuses an event-triggered job that names no event', async () => {
    // It could never fire, which is the setting-with-no-effect this field exists to avoid.
    const res = await apiRequest(app)
      .post('/api/taskSchedules')
      .send({ name: 'Nameless', trigger: 'event' })
      .expect(400);

    expect(res.body.error).toBe('an event-triggered job must name an event');
  });

  it('refuses an event the dispatcher does not know', async () => {
    const res = await apiRequest(app)
      .post('/api/taskSchedules')
      .send({ name: 'Bogus', trigger: 'event', event: 'workflow.run.exploded' })
      .expect(400);

    expect(res.body.error).toContain('unknown job event');
  });

  it('allows flipping the trigger with a partial write', async () => {
    // A PUT merges and cannot delete a field, so the event an event-triggered job was
    // created with stays behind. Enforcing the pairing the other way round would make
    // this edit impossible; the leftover is inert because the panel reads `event` only
    // when the trigger is `'event'`.
    await createTask({ id: 'tr-flip', name: 'Flip', trigger: 'event', event: 'runtime.offline' });

    const res = await apiRequest(app).put('/api/taskSchedules/tr-flip').send({ trigger: 'manual' }).expect(200);

    expect(res.body.data).toMatchObject({ trigger: 'manual' });
  });

  it('allows a legacy row with no trigger at all', async () => {
    // Every row written before the field existed is a cron schedule, and must keep
    // saving without one.
    expect(await createTask({ id: 'tr-legacy', name: 'Legacy', cron: '0 6 * * *' })).toMatchObject({
      id: 'tr-legacy',
    });
  });
});

describe('POST /api/taskSchedules/:id/run', () => {
  beforeEach(() => {
    runWorkflow.mockClear();
  });

  it('404s a task that is not there', async () => {
    const res = await apiRequest(app).post('/api/taskSchedules/absent/run').send({}).expect(404);

    expect(res.body.error).toContain('Task not found: absent');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('400s a task with neither a workflow nor an agent to run', async () => {
    // A manual task that was never pointed at a workflow or an agent has nothing
    // to execute; saying so is more useful than a 500 from deeper in.
    await createTask({ id: 't-nowf', name: 'No workflow' });

    const res = await apiRequest(app).post('/api/taskSchedules/t-nowf/run').send({}).expect(400);

    expect(res.body.error).toContain('neither an agentId nor a workflowId');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('runs the agent when the task names one instead of a workflow', async () => {
    // `agentId` used to be stored and never consulted, so this path did not exist.
    repos.agentRepository.add({
      id: 'agent-1',
      name: 'JAYNE',
      model: 'gemma4:e4b',
      systemPrompt: 'You are JAYNE.',
      status: 'active',
      capabilities: {},
    } as never);
    await createTask({ id: 't-agent', name: 'Summarize the inbox', agentId: 'agent-1' });

    const res = await apiRequest(app).post('/api/taskSchedules/t-agent/run').send({}).expect(201);

    expect(res.body.data).toMatchObject({ reply: 'agent reply', toolsEnabled: false });
    expect(res.body.data.run).toMatchObject({
      agentId: 'agent-1',
      label: 'Summarize the inbox',
      trigger: 'schedule',
      scheduleId: 't-agent',
      status: 'completed',
    });
    expect(runWorkflow).not.toHaveBeenCalled();
    // The schedule records its own outcome, like the workflow path does.
    const task = repos.taskScheduleRepository.list().find((entry) => entry.id === 't-agent');
    expect(task?.lastStatus).toBe('completed');
    expect(task?.lastRunAt).toBeTruthy();
  });

  it('404s when the task points at a workflow that is gone', async () => {
    // A task outlives the workflow it references if the workflow is deleted.
    await createTask({ id: 't-dangling', name: 'Dangling', workflowId: 'w-deleted' });

    const res = await apiRequest(app).post('/api/taskSchedules/t-dangling/run').send({}).expect(404);

    expect(res.body.error).toContain('Workflow not found for task: w-deleted');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('runs the workflow and records the outcome on the task', async () => {
    await createTask({ id: 't-runnable', name: 'Runnable', workflowId: 'w-run' });

    const res = await apiRequest(app).post('/api/taskSchedules/t-runnable/run').send({}).expect(201);

    expect(res.body.data).toMatchObject({ id: 'run-1', status: 'completed' });
    const list = await apiRequest(app).get('/api/taskSchedules').expect(200);
    const task = (list.body.data as TaskSchedule[]).find((entry) => entry.id === 't-runnable');
    // `completedAt` is preferred over `startedAt`, so the panel shows when it finished.
    expect(task?.lastRunAt).toBe('2026-01-01T00:05:00.000Z');
    expect(task?.lastStatus).toBe('completed');
  });

  it('passes the task id and the request input to the run', async () => {
    await createTask({ id: 't-args', name: 'Args', workflowId: 'w-run' });

    await apiRequest(app)
      .post('/api/taskSchedules/t-args/run')
      .send({ input: { topic: 'release notes' } })
      .expect(201);

    expect(runWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w-run' }),
      'task',
      expect.objectContaining({ taskId: 't-args', topic: 'release notes' }),
    );
  });

  it('falls back to the start time when the run has not finished', async () => {
    await createTask({ id: 't-running', name: 'Running', workflowId: 'w-run' });
    runWorkflow.mockResolvedValueOnce({
      id: 'run-2',
      workflowId: 'w-run',
      workflowName: 'Runnable',
      status: 'running',
      trigger: 'task',
      startedAt: '2026-01-01T00:00:00.000Z',
    } as never);

    await apiRequest(app).post('/api/taskSchedules/t-running/run').send({}).expect(201);

    const list = await apiRequest(app).get('/api/taskSchedules').expect(200);
    const task = (list.body.data as TaskSchedule[]).find((entry) => entry.id === 't-running');
    // A run still in flight has no `completedAt`, so the start time is what the panel
    // has to show -- and the status is recorded as-is rather than assumed complete.
    expect(task?.lastRunAt).toBe('2026-01-01T00:00:00.000Z');
    expect(task?.lastStatus).toBe('running');
  });

  it('reports a failing run as a 500 without recording a status', async () => {
    await createTask({ id: 't-fails', name: 'Fails', workflowId: 'w-run' });
    runWorkflow.mockRejectedValueOnce(new Error('executor exploded'));

    const res = await apiRequest(app).post('/api/taskSchedules/t-fails/run').send({}).expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'executor exploded' });
    const list = await apiRequest(app).get('/api/taskSchedules').expect(200);
    const task = (list.body.data as TaskSchedule[]).find((entry) => entry.id === 't-fails');
    // Nothing ran, so nothing is recorded.
    expect(task?.lastRunAt).toBeUndefined();
  });
});
