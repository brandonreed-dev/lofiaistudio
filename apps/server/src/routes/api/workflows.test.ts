import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Workflow, WorkflowVersion } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the workflow routes.
 *
 * It was at 22.7% — 65 uncovered lines. CRUD itself is the shared helper, so what is
 * covered here is the three things this router adds: the ComfyUI-native view, the
 * version snapshots, and one-off execution.
 *
 * The version logic is the part worth reading closely. Version numbers are derived
 * per workflow from the highest existing one rather than from a global counter, so a
 * workflow created after another one still starts at 1.
 */
let createWorkflowsRouter: typeof import('./workflows.js').createWorkflowsRouter;
let createWorkflowHistoryRouters: typeof import('./workflows.js').createWorkflowHistoryRouters;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** What `runWorkflow` returns; each test can override it. */
const runWorkflow = vi.fn(async () => ({
  id: 'run-1',
  workflowId: 'w1',
  workflowName: 'Nightly',
  status: 'completed',
  trigger: 'manual',
  startedAt: '2026-01-01T00:00:00.000Z',
}));

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-workflows-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createWorkflowsRouter, createWorkflowHistoryRouters } = await import('./workflows.js'));
  repos = await import('../../services/repositories/index.js');

  const history = createWorkflowHistoryRouters();
  app = express();
  app.use(express.json());
  app.use('/api/workflows', createWorkflowsRouter({ runWorkflow: runWorkflow as never }));
  app.use('/api/workflow-results', history.resultsRouter);
  app.use('/api/workflow-runs', history.runsRouter);
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Stores a workflow directly and returns it. */
function seedWorkflow(id: string, overrides: Partial<Workflow> = {}): Workflow {
  const workflow = {
    id,
    name: id,
    description: `${id} description`,
    nodes: [{ id: 'n1', type: 'model.text', position: { x: 0, y: 0 }, config: {} }],
    edges: [],
    enabled: true,
    ...overrides,
  } as unknown as Workflow;
  repos.workflowRepository.add(workflow as never);
  return workflow;
}

/** Saves a version snapshot through the API and returns it. */
async function saveVersion(workflowId: string, message?: string): Promise<WorkflowVersion> {
  const res = await apiRequest(app)
    .post(`/api/workflows/${workflowId}/versions`)
    .send(message === undefined ? {} : { message })
    .expect(201);
  return res.body.data as WorkflowVersion;
}

describe('GET /api/workflows/:id/comfyui', () => {
  it('returns the queueable graph and the parameter manifest', async () => {
    seedWorkflow('w-comfy');

    const res = await apiRequest(app).get('/api/workflows/w-comfy/comfyui').expect(200);

    // The panel renders one control per manifest entry, so both keys have to be there.
    expect(res.body.data).toMatchObject({ workflowId: 'w-comfy', name: 'w-comfy' });
    expect(res.body.data).toHaveProperty('comfyWorkflow');
    expect(res.body.data).toHaveProperty('parameterManifest');
  });

  it('404s a workflow that is not there', async () => {
    const res = await apiRequest(app).get('/api/workflows/absent/comfyui').expect(404);

    expect(res.body.error).toBe('Workflow not found: absent');
  });
});

describe('project attribution validation', () => {
  it('refuses an attribution field that is not a string', async () => {
    // The panels filter by these fields, so a number where an id belongs would land in a bucket nobody
    // can select — refused at the door rather than stored and invisible.
    const res = await apiRequest(app)
      .post('/api/workflows')
      .send({ id: 'attr-bad', name: 'Bad', projectId: 42 })
      .expect(400);

    expect(res.body.error).toBe('projectId must be a string');
  });
});

describe('workflow versions', () => {
  it('numbers versions per workflow, starting at one', async () => {
    // Two workflows, saved in sequence: the second must not inherit a global counter.
    seedWorkflow('w-a');
    seedWorkflow('w-b');

    expect((await saveVersion('w-a')).versionNumber).toBe(1);
    expect((await saveVersion('w-a')).versionNumber).toBe(2);
    expect((await saveVersion('w-b')).versionNumber).toBe(1);
  });

  it('snapshots the workflow content and carries the optional message', async () => {
    seedWorkflow('w-snap', { name: 'Snapshot me' });

    const version = await saveVersion('w-snap', 'before the refactor');

    expect(version).toMatchObject({
      workflowId: 'w-snap',
      name: 'Snapshot me',
      description: 'w-snap description',
      message: 'before the refactor',
      enabled: true,
    });
    expect(version.nodes).toHaveLength(1);
    expect(version.id).toBeTruthy();
    expect(version.createdAt).toBeTruthy();
  });

  it('omits the message when none is sent', async () => {
    seedWorkflow('w-nomsg');

    expect(await saveVersion('w-nomsg')).not.toHaveProperty('message');
  });

  it('404s saving a version for a workflow that is not there', async () => {
    const res = await apiRequest(app).post('/api/workflows/absent/versions').send({}).expect(404);

    expect(res.body.error).toBe('Workflow not found: absent');
  });

  it('lists a workflow versions newest first', async () => {
    seedWorkflow('w-list');
    await saveVersion('w-list');
    await saveVersion('w-list');
    await saveVersion('w-list');

    const res = await apiRequest(app).get('/api/workflows/w-list/versions').expect(200);

    expect((res.body.data as WorkflowVersion[]).map((version) => version.versionNumber)).toEqual([3, 2, 1]);
  });

  it('lists only the requested workflow versions', async () => {
    seedWorkflow('w-mine');
    seedWorkflow('w-other');
    await saveVersion('w-mine');
    await saveVersion('w-other');

    const res = await apiRequest(app).get('/api/workflows/w-mine/versions').expect(200);

    expect((res.body.data as WorkflowVersion[]).every((version) => version.workflowId === 'w-mine')).toBe(true);
    expect(res.body.data).toHaveLength(1);
  });

  it('returns an empty list for a workflow with no versions', async () => {
    const res = await apiRequest(app).get('/api/workflows/never-saved/versions').expect(200);

    expect(res.body.data).toEqual([]);
  });
});

describe('restoring a version', () => {
  it('puts the saved nodes and edges back and records an activity event', async () => {
    const original = seedWorkflow('w-restore');
    const version = await saveVersion('w-restore');
    // Move the workflow on, then roll it back.
    repos.workflowRepository.update('w-restore', { nodes: [] as never, edges: [] as never });

    const res = await apiRequest(app)
      .post(`/api/workflows/w-restore/versions/${version.id}/restore`)
      .send({})
      .expect(200);

    expect(res.body.data.nodes).toEqual(original.nodes);
    const event = repos.activityRepository.list().find((entry) => entry.entityId === 'w-restore');
    expect(event).toMatchObject({
      type: 'workflow.version.restored',
      tone: 'purple',
      message: '"w-restore" restored to v1.',
    });
  });

  it('404s a version id that does not exist', async () => {
    seedWorkflow('w-missing-version');

    const res = await apiRequest(app)
      .post('/api/workflows/w-missing-version/versions/absent/restore')
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Version not found');
  });

  it('404s a version that belongs to a different workflow', async () => {
    // The lookup matches on both ids, so a version cannot be restored across workflows.
    seedWorkflow('w-owner');
    seedWorkflow('w-thief');
    const version = await saveVersion('w-owner');

    const res = await apiRequest(app)
      .post(`/api/workflows/w-thief/versions/${version.id}/restore`)
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Version not found');
  });

  it('404s a restore when the workflow itself is gone', async () => {
    // A version can outlive its workflow: the snapshot was taken, then the workflow
    // was deleted. The version lookup succeeds and the update is what fails.
    seedWorkflow('w-deleted');
    const version = await saveVersion('w-deleted');
    repos.workflowRepository.remove('w-deleted');

    const res = await apiRequest(app)
      .post(`/api/workflows/w-deleted/versions/${version.id}/restore`)
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Workflow not found');
  });
});

describe('POST /api/workflows/:id/run', () => {
  beforeEach(() => {
    runWorkflow.mockClear();
    runWorkflow.mockResolvedValue({
      id: 'run-1',
      workflowId: 'w1',
      workflowName: 'Nightly',
      status: 'completed',
      trigger: 'manual',
      startedAt: '2026-01-01T00:00:00.000Z',
    } as never);
  });

  it('404s a workflow that is not there', async () => {
    const res = await apiRequest(app).post('/api/workflows/absent/run').send({}).expect(404);

    expect(res.body.error).toBe('Workflow not found: absent');
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('runs it and returns the run record', async () => {
    seedWorkflow('w-run');

    const res = await apiRequest(app).post('/api/workflows/w-run/run').send({}).expect(201);

    expect(res.body.data).toMatchObject({ id: 'run-1', status: 'completed' });
  });

  it('defaults the trigger to manual when the body omits one', async () => {
    // The panel's Run button sends no trigger; the record still has to name one.
    seedWorkflow('w-default');

    await apiRequest(app).post('/api/workflows/w-default/run').send({}).expect(201);

    expect(runWorkflow).toHaveBeenCalledWith(expect.objectContaining({ id: 'w-default' }), 'manual', undefined);
  });

  it('passes an explicit trigger and input through', async () => {
    seedWorkflow('w-explicit');

    await apiRequest(app)
      .post('/api/workflows/w-explicit/run')
      .send({ trigger: 'schedule', input: { topic: 'x' } })
      .expect(201);

    expect(runWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'w-explicit' }),
      'schedule',
      expect.objectContaining({ topic: 'x' }),
    );
  });

  it('reports a failing run as a 500 with its message', async () => {
    seedWorkflow('w-fails');
    runWorkflow.mockRejectedValueOnce(new Error('executor exploded'));

    const res = await apiRequest(app).post('/api/workflows/w-fails/run').send({}).expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'executor exploded' });
  });
});

describe('workflow history routers', () => {
  it('lists results newest first', async () => {
    repos.workflowResultRepository.add({ id: 'res-old', createdAt: '2026-01-01T00:00:00.000Z' } as never);
    repos.workflowResultRepository.add({ id: 'res-new', createdAt: '2026-06-01T00:00:00.000Z' } as never);

    const res = await apiRequest(app).get('/api/workflow-results').expect(200);

    expect(res.body.data[0]).toMatchObject({ id: 'res-new' });
  });

  it('lists runs newest first', async () => {
    repos.workflowRunRepository.add({ id: 'run-old', startedAt: '2026-01-01T00:00:00.000Z' } as never);
    repos.workflowRunRepository.add({ id: 'run-new', startedAt: '2026-06-01T00:00:00.000Z' } as never);

    const res = await apiRequest(app).get('/api/workflow-runs').expect(200);

    expect(res.body.data[0]).toMatchObject({ id: 'run-new' });
  });

  it('reports a failing results store as a 500', async () => {
    const spy = vi.spyOn(repos.workflowResultRepository, 'list').mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      const res = await apiRequest(app).get('/api/workflow-results').expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
    } finally {
      spy.mockRestore();
    }
  });

  it('reports a failing runs store as a 500', async () => {
    const spy = vi.spyOn(repos.workflowRunRepository, 'list').mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      const res = await apiRequest(app).get('/api/workflow-runs').expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('workflow route failure paths', () => {
  /** Runs `run` with `target[method]` throwing, then restores it. */
  async function withThrowing<T extends object>(target: T, method: keyof T, run: () => Promise<void>) {
    const spy = vi.spyOn(target, method).mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
  }

  /** Asserts a request answers 500 with the store's message in the envelope. */
  async function expectStoreFailure(request: Promise<{ status: number; body: unknown }>) {
    const res = await request;
    expect(res.status).toBe(500);
    expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
  }

  it('reports a failing workflow store on the ComfyUI view', async () => {
    await withThrowing(repos.workflowRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/workflows/anything/comfyui')),
    );
  });

  it('reports a failing workflow store when saving a version', async () => {
    await withThrowing(repos.workflowRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).post('/api/workflows/anything/versions').send({})),
    );
  });

  it('reports a failing version store when listing versions', async () => {
    await withThrowing(repos.workflowVersionRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).get('/api/workflows/anything/versions')),
    );
  });

  it('reports a failing version store when restoring', async () => {
    await withThrowing(repos.workflowVersionRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).post('/api/workflows/anything/versions/v1/restore').send({})),
    );
  });

  it('reports a failing workflow store when running', async () => {
    await withThrowing(repos.workflowRepository, 'list', () =>
      expectStoreFailure(apiRequest(app).post('/api/workflows/anything/run').send({})),
    );
  });
});
