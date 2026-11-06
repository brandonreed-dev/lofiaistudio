import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Project } from '@lofiaistudio/shared';
import { INTERNAL_PROJECT_ID, LOFIAISTUDIO_PROJECT_ID, LOFIAISTUDIO_PROJECT_NAME } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';
import { SupervisorError } from '../../services/runtimes/processSupervisor.js';

/**
 * Tests for the project routes.
 *
 * Two things are being covered here, and the first is the more valuable: `projects`
 * is the first router to exercise `createCrudRoutes` in `context.ts`, which is the
 * shared CRUD implementation behind eight collections. The validation, the
 * generated-id fallback, the 404s and the activity side-effect all live there, so
 * these tests pin behaviour that every other CRUD collection inherits.
 *
 * The second is `GET /projects/:projectId/summary`, which scopes three collections to
 * one project.
 */
let createProjectsRouter: typeof import('./projects.js').createProjectsRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-projects-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createProjectsRouter } = await import('./projects.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  // The CRUD routes read `req.body`, so the parser has to be mounted ahead of them.
  app.use(express.json());
  app.use('/api/projects', createProjectsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Creates a project and returns the stored record. */
async function createProject(body: Record<string, unknown>): Promise<Project> {
  const res = await apiRequest(app).post('/api/projects').send(body).expect(201);
  expect(res.body.success).toBe(true);
  return res.body.data as Project;
}

/** The activity events recorded against one entity. */
function activityFor(entityId: string) {
  return repos.activityRepository.list().filter((event) => event.entityId === entityId);
}

describe('project CRUD (via the shared createCrudRoutes)', () => {
  it('creates with a generated id and records an activity event', async () => {
    const project = await createProject({ name: 'Alpha' });

    expect(project.id).toBeTruthy();
    expect(project.name).toBe('Alpha');
    // The id and the timestamps are stamped by the route, not the caller.
    expect(project.createdAt).toBeTruthy();
    expect(project.updatedAt).toBeTruthy();

    const events = activityFor(project.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'projects.created',
      entityType: 'projects',
      // The message names the record rather than reading "undefined was created".
      message: 'Alpha was created.',
    });
  });

  it('keeps a caller-supplied id', async () => {
    // The seeder and the import path both rely on this; generating a new id would
    // silently duplicate a record instead of updating it.
    expect(await createProject({ id: 'fixed-id', name: 'Fixed' })).toMatchObject({ id: 'fixed-id' });
  });

  it('lists what is stored', async () => {
    await createProject({ id: 'listed', name: 'Listed' });

    const res = await apiRequest(app).get('/api/projects').expect(200);
    const ids = (res.body.data as Project[]).map((project) => project.id);

    expect(ids).toContain('listed');
  });

  it('rejects a create with no name', async () => {
    const res = await apiRequest(app).post('/api/projects').send({}).expect(400);

    expect(res.body.success).toBe(false);
    // The message names the offending field rather than saying "invalid body".
    expect(res.body.error).toContain('name');
  });

  it('rejects an empty name', async () => {
    await apiRequest(app).post('/api/projects').send({ name: '' }).expect(400);
  });

  it('updates a record and bumps updatedAt', async () => {
    const project = await createProject({ id: 'to-update', name: 'Before' });

    const res = await apiRequest(app).put('/api/projects/to-update').send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ id: 'to-update', name: 'After' });
    expect(Date.parse(res.body.data.updatedAt)).toBeGreaterThanOrEqual(Date.parse(project.updatedAt));
    expect(activityFor('to-update').some((event) => event.type === 'projects.updated')).toBe(true);
  });

  it('404s an update for an id that is not there', async () => {
    const res = await apiRequest(app).put('/api/projects/absent').send({ name: 'X' }).expect(404);

    expect(res.body.error).toContain('not found');
  });

  it('deletes a record and records the deletion', async () => {
    await createProject({ id: 'to-delete', name: 'Doomed' });

    const res = await apiRequest(app).delete('/api/projects/to-delete').expect(200);
    expect(res.body.data).toBe(true);

    const list = await apiRequest(app).get('/api/projects').expect(200);
    expect((list.body.data as Project[]).map((project) => project.id)).not.toContain('to-delete');
    expect(activityFor('to-delete').some((event) => event.type === 'projects.deleted')).toBe(true);
  });

  it('404s a delete for an id that is not there', async () => {
    const res = await apiRequest(app).delete('/api/projects/absent').expect(404);

    expect(res.body.error).toContain('not found');
  });
});

describe('GET /api/projects/:projectId/summary', () => {
  /** Seeds a project plus a second one to prove the scoping actually filters. */
  async function seedScoped() {
    const mine = await createProject({ id: 'mine', name: 'Mine' });
    const other = await createProject({ id: 'other', name: 'Other' });

    repos.workflowRepository.add({ id: 'w-mine-1', name: 'W1', project: mine.id } as never);
    repos.workflowRepository.add({ id: 'w-mine-2', name: 'W2', project: mine.id } as never);
    repos.workflowRepository.add({ id: 'w-other', name: 'W3', project: other.id } as never);

    repos.agentRepository.add({ id: 'a-mine', name: 'A1', project: mine.id } as never);
    repos.agentRepository.add({ id: 'a-other', name: 'A2', project: other.id } as never);

    // 25 events for this project, so the 20-item cap is exercised.
    for (let index = 0; index < 25; index += 1) {
      repos.activityRepository.add({
        id: `mine-e${index}`,
        type: 'chat.created',
        title: 't',
        message: 'm',
        tone: 'blue',
        projectId: mine.id,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      } as never);
    }
    repos.activityRepository.add({
      id: 'other-e',
      type: 'chat.created',
      title: 't',
      message: 'm',
      tone: 'blue',
      projectId: other.id,
      createdAt: '2026-01-01T00:00:00.000Z',
    } as never);

    return mine;
  }

  it('404s a project that is not there', async () => {
    const res = await apiRequest(app).get('/api/projects/absent/summary').expect(404);

    expect(res.body.error).toContain('Project not found');
  });

  it('scopes the workflow and agent counts to the project', async () => {
    const mine = await seedScoped();

    const res = await apiRequest(app).get(`/api/projects/${mine.id}/summary`).expect(200);

    expect(res.body.data).toMatchObject({ workflows: 2, agents: 1 });
  });

  it('returns the project itself alongside the counts', async () => {
    const mine = await seedScoped();

    const res = await apiRequest(app).get(`/api/projects/${mine.id}/summary`).expect(200);

    expect(res.body.data.project).toMatchObject({ id: 'mine', name: 'Mine' });
  });

  it('scopes activity to the project and caps it at twenty', async () => {
    const mine = await seedScoped();

    const res = await apiRequest(app).get(`/api/projects/${mine.id}/summary`).expect(200);
    const activity = res.body.data.activity as Array<{ id: string }>;

    expect(activity).toHaveLength(20);
    // Another project's event must not appear, even though it is the only one that
    // would otherwise be oldest.
    expect(activity.map((event) => event.id)).not.toContain('other-e');
  });

  it('reports a repository failure as a 500 in the standard envelope', async () => {
    // The summary handler wraps its body in one try/catch, so a failing store has to
    // surface as a normal failure response rather than an unhandled rejection.
    const spy = vi.spyOn(repos.projectRepository, 'list').mockImplementation(() => {
      throw new Error('store unavailable');
    });
    try {
      const res = await apiRequest(app).get('/api/projects/anything/summary').expect(500);

      expect(res.body).toMatchObject({ success: false, error: 'store unavailable' });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('built-in projects (the middleware)', () => {
  it('adds the two the scope rules name, and flags the rows that predate the flag', async () => {
    // An install seeded before project scoping existed: Internal is there (renamed, and without the
    // flag) and the reference project was never created. The middleware is what makes the scope
    // picker's two named options real on such an install.
    repos.projectRepository.replace([
      {
        id: INTERNAL_PROJECT_ID,
        name: 'Renamed internal',
        description: '',
        status: 'active',
        environment: 'local',
        members: [],
        retentionDays: 90,
        nodes: [],
        edges: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const res = await apiRequest(app).get('/api/projects').expect(200);
    const rows = res.body.data as Project[];

    expect(rows.map((row) => row.id)).toEqual([INTERNAL_PROJECT_ID, LOFIAISTUDIO_PROJECT_ID]);
    // Add-only: the user's row keeps its name, and only gains the flag.
    expect(rows.find((row) => row.id === INTERNAL_PROJECT_ID)).toMatchObject({
      builtIn: true,
      name: 'Renamed internal',
    });
    expect(rows.find((row) => row.id === LOFIAISTUDIO_PROJECT_ID)).toMatchObject({
      builtIn: true,
      name: LOFIAISTUDIO_PROJECT_NAME,
    });
  });
});

describe('the canvas, the checkout and the stack', () => {
  /** A supervisor double: records what was started and can refuse on demand. */
  function fakeSupervisor(refuse?: string) {
    const started: string[] = [];
    return {
      started,
      supervisor: {
        available: () => true,
        snapshot: () => ({ enabled: true, services: [] }),
        status: (service: string) => ({ service, state: 'stopped' }),
        start: (service: string) => {
          if (refuse) {
            const error = new Error(refuse);
            error.name = 'SupervisorError';
            throw error;
          }
          started.push(service);
          return { service, state: 'starting' };
        },
        stop: (service: string) => ({ service, state: 'stopped' }),
        restart: (service: string) => ({ service, state: 'starting' }),
        logs: () => ({ lines: [], cursor: 0 }),
        settled: async (service: string) => ({ service, state: 'running' }),
        startAutoStart: async () => {},
        stopAll: async () => {},
      } as never,
    };
  }

  function appWith(supervisor: ReturnType<typeof fakeSupervisor>) {
    const instance = express();
    instance.use(express.json());
    instance.use('/api/projects', createProjectsRouter({ supervisor: supervisor.supervisor }));
    return instance;
  }

  it('reports one row per node, and says `declared` where nothing measures it', async () => {
    const project = await createProject({
      name: 'Status project',
      nodes: [
        { id: 'env', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
        { id: 'db', type: 'database', label: 'Postgres', x: 10, y: 10, config: {} },
      ],
      edges: [{ id: 'e1', from: 'env', to: 'db' }],
    });

    const res = await apiRequest(app).get(`/api/projects/${project.id}/status`).expect(200);
    const data = res.body.data as {
      nodes: Array<{ nodeId: string; state: string; measured: boolean; detail: string }>;
    };

    expect(data.nodes.map((node) => node.nodeId)).toEqual(['env', 'db']);
    // Neither node has a live source, and both say so rather than painting a calm green.
    for (const node of data.nodes) {
      expect(node.state).toBe('declared');
      expect(node.measured).toBe(false);
      expect(node.detail.length).toBeGreaterThan(0);
    }
  });

  it('404s a status read for a project that does not exist', async () => {
    await apiRequest(app).get('/api/projects/nope/status').expect(404);
  });

  it('answers the checkout read, and 404s a project that does not exist', async () => {
    const project = await createProject({ name: 'Git project', nodes: [], edges: [] });

    // `null` is a real answer here: this test store has no checkout above it.
    const res = await apiRequest(app).get(`/api/projects/${project.id}/git`).expect(200);
    const data = res.body.data as { branch?: string } | null;
    expect(data === null || typeof data.branch === 'string').toBe(true);
    await apiRequest(app).get('/api/projects/nope/git').expect(404);
  });

  it('refuses a stack run whose environment declares no supervised runtime', async () => {
    const fake = fakeSupervisor();
    const project = await createProject({
      name: 'Undeclared stack',
      nodes: [
        { id: 'env', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
        { id: 'fe', type: 'service', label: 'Web', x: 10, y: 10, config: { port: 5173 } },
      ],
      edges: [{ id: 'e1', from: 'env', to: 'fe' }],
    });

    const res = await apiRequest(appWith(fake))
      .post(`/api/projects/${project.id}/stack/run`)
      .send({ environment: 'dev' })
      .expect(400);

    // An empty success would be the dishonest answer: nothing was startable, and the reason says why.
    expect(res.body.error).toContain('names a runtime Studio can start');
    expect(fake.started).toEqual([]);
  });

  it('starts the services an environment declares, and reports what was skipped', async () => {
    const fake = fakeSupervisor();
    const project = await createProject({
      name: 'Declared stack',
      nodes: [
        { id: 'env', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
        { id: 'img', type: 'service', label: 'ComfyUI', x: 10, y: 10, config: { service: 'comfyui' } },
        { id: 'fe', type: 'service', label: 'Web', x: 20, y: 10, config: { port: 5173 } },
      ],
      edges: [
        { id: 'e1', from: 'env', to: 'img' },
        { id: 'e2', from: 'env', to: 'fe' },
      ],
    });

    const res = await apiRequest(appWith(fake))
      .post(`/api/projects/${project.id}/stack/run`)
      .send({ environment: 'dev' })
      .expect(200);
    const data = res.body.data as { started: Array<{ service: string }>; skipped: Array<{ nodeId: string }> };

    expect(fake.started).toEqual(['comfyui']);
    expect(data.started.map((entry) => entry.service)).toEqual(['comfyui']);
    // The web node is named as skipped rather than silently dropped.
    expect(data.skipped.map((entry) => entry.nodeId)).toEqual(['fe']);
  });

  it('reports a service the supervisor refuses, without hiding the ones that started', async () => {
    const fake = fakeSupervisor();
    const project = await createProject({
      name: 'Mixed stack',
      nodes: [
        { id: 'env', type: 'environment.dev', label: 'Dev', x: 0, y: 0, config: {} },
        { id: 'img', type: 'service', label: 'ComfyUI', x: 10, y: 10, config: { service: 'comfyui' } },
      ],
      edges: [{ id: 'e1', from: 'env', to: 'img' }],
    });

    // The route asks the supervisor for the state it reports, so a refusal there is a refusal here.
    const refusing = appWith(fake);
    (fake.supervisor as unknown as { start: (service: string) => unknown }).start = () => {
      throw new SupervisorError('not-enabled', 'comfyui is crash-looping');
    };

    const res = await apiRequest(refusing).post(`/api/projects/${project.id}/stack/run`).send({ environment: 'dev' });

    expect(res.body).toMatchObject({ success: true });
    const data = res.body.data as { started: Array<{ service: string; error?: string }> };
    expect(data.started[0]).toMatchObject({ service: 'comfyui', error: 'comfyui is crash-looping' });
  });

  it('refuses a stack run for an environment the graph does not have', async () => {
    const fake = fakeSupervisor();
    const project = await createProject({ name: 'No prod', nodes: [], edges: [] });

    const res = await apiRequest(appWith(fake))
      .post(`/api/projects/${project.id}/stack/run`)
      .send({ environment: 'prod' })
      .expect(400);

    expect(res.body.error).toContain('no prod environment');
  });
});
