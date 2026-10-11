import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { ActivityEvent } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the saved-ComfyUI-workflow library routes.
 *
 * It was at 16.7% — 35 uncovered lines, the worst file in `routes/`. The handlers had
 * been copy-pasted into the image, video and 3D routers before being extracted here, so
 * this one file covers all three modalities: `purpose` and `tone` are the only things
 * that differ between them.
 *
 * The library is stubbed — it reads and writes a directory on disk and has its own
 * tests. What matters here is the route's contract: the validation, the name fallback,
 * the URL-decoded id, and the activity event it records on import.
 */
const libraryMocks = vi.hoisted(() => ({
  listWorkflows: vi.fn(),
  importWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
}));

vi.mock('../../services/comfyWorkflowLibrary.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/comfyWorkflowLibrary.js')>();
  return { ...actual, comfyWorkflowLibrary: libraryMocks };
});

let registerComfyWorkflowRoutes: typeof import('./comfyWorkflowRoutes.js').registerComfyWorkflowRoutes;
let createApiRouteHelpers: typeof import('./context.js').createApiRouteHelpers;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

/** One library entry, as `listWorkflows` returns them. */
function entry(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    source: 'studio',
    format: 'api',
    nodeCount: 3,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-comfyworkflows-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ registerComfyWorkflowRoutes } = await import('./comfyWorkflowRoutes.js'));
  ({ createApiRouteHelpers } = await import('./context.js'));
  repos = await import('../../services/repositories/index.js');

  const router = express.Router();
  registerComfyWorkflowRoutes(router, createApiRouteHelpers(router), { purpose: 'video generation', tone: 'purple' });

  app = express();
  app.use(express.json());
  app.use('/api/video', router);
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** The activity events recorded against one workflow id. */
function activityFor(entityId: string): ActivityEvent[] {
  return repos.activityRepository.list().filter((event) => event.entityId === entityId);
}

describe('GET /api/video/workflows', () => {
  it('returns the library listing', async () => {
    libraryMocks.listWorkflows.mockReturnValue([entry('studio/a'), entry('comfyui/b', { source: 'comfyui' })]);

    const res = await apiRequest(app).get('/api/video/workflows').expect(200);

    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({ id: 'studio/a', source: 'studio' });
  });

  it('reports a failing library as a 500 in the standard envelope', async () => {
    libraryMocks.listWorkflows.mockImplementation(() => {
      throw new Error('directory unreadable');
    });

    const res = await apiRequest(app).get('/api/video/workflows').expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'directory unreadable' });
  });
});

describe('POST /api/video/workflows', () => {
  beforeEach(() => {
    libraryMocks.importWorkflow.mockClear();
    libraryMocks.importWorkflow.mockReturnValue(entry('studio/imported', { name: 'Imported', nodeCount: 7 }));
  });

  it('imports the graph and returns the new entry', async () => {
    const res = await apiRequest(app)
      .post('/api/video/workflows')
      .send({ name: 'Imported', workflow: { '1': { class_type: 'KSampler' } } })
      .expect(201);

    expect(res.body.data).toMatchObject({ id: 'studio/imported', name: 'Imported', nodeCount: 7 });
    expect(libraryMocks.importWorkflow).toHaveBeenCalledWith('Imported', { '1': { class_type: 'KSampler' } });
  });

  it('falls back to a default name when none is given', async () => {
    // The library needs *a* name to write the file under, and an empty one would
    // produce an unaddressable path.
    await apiRequest(app)
      .post('/api/video/workflows')
      .send({ workflow: { '1': {} } })
      .expect(201);

    expect(libraryMocks.importWorkflow).toHaveBeenCalledWith('imported_workflow', { '1': {} });
  });

  it('records an activity event naming the workflow and the purpose it serves', async () => {
    // `purpose` and `tone` are the only things that differ between the image, video
    // and 3D copies of this handler, so they are what the extraction has to preserve.
    await apiRequest(app)
      .post('/api/video/workflows')
      .send({ name: 'Imported', workflow: { '1': {} } })
      .expect(201);

    const event = activityFor('studio/imported')[0];
    expect(event).toMatchObject({
      type: 'workflow.imported',
      tone: 'purple',
      entityType: 'workflow',
      message: 'Imported (7 nodes) is available for video generation.',
    });
  });

  it('400s a body with no workflow at all', async () => {
    // `z.unknown()` accepts `null`, so the guard is what rejects a present-but-falsy
    // value rather than the schema.
    const res = await apiRequest(app).post('/api/video/workflows').send({ workflow: null }).expect(400);

    expect(res.body.error).toContain('workflow (the ComfyUI workflow JSON) is required');
    expect(libraryMocks.importWorkflow).not.toHaveBeenCalled();
  });

  it('400s a name that is not a string', async () => {
    const res = await apiRequest(app)
      .post('/api/video/workflows')
      .send({ name: 42, workflow: { '1': {} } })
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(libraryMocks.importWorkflow).not.toHaveBeenCalled();
  });

  it('reports a graph the library cannot parse as a 500 with its message', async () => {
    libraryMocks.importWorkflow.mockImplementation(() => {
      throw new Error('Not a recognizable ComfyUI workflow (expected API or UI format JSON)');
    });

    const res = await apiRequest(app)
      .post('/api/video/workflows')
      .send({ workflow: { nonsense: true } })
      .expect(500);

    expect(res.body.error).toContain('Not a recognizable ComfyUI workflow');
  });
});

describe('DELETE /api/video/workflows/:id', () => {
  it('deletes a Studio-managed workflow', async () => {
    libraryMocks.deleteWorkflow.mockReturnValue(true);

    const res = await apiRequest(app).delete('/api/video/workflows/studio%2Fmine').expect(200);

    expect(res.body.data).toBe(true);
    // The id is a path (`<source>/<relative path>`), so it arrives URL-encoded and has
    // to be decoded before it reaches the library.
    expect(libraryMocks.deleteWorkflow).toHaveBeenCalledWith('studio/mine');
  });

  it('404s a workflow the library will not delete', async () => {
    // ComfyUI-native workflows are read-only, so the library declines rather than
    // throwing, and the route has to turn that into a 404.
    libraryMocks.deleteWorkflow.mockReturnValue(false);

    const res = await apiRequest(app).delete('/api/video/workflows/comfyui%2Ftheirs').expect(404);

    expect(res.body.error).toBe('Workflow not found');
  });

  it('reports a failing delete as a 500 in the standard envelope', async () => {
    libraryMocks.deleteWorkflow.mockImplementation(() => {
      throw new Error('permission denied');
    });

    const res = await apiRequest(app).delete('/api/video/workflows/studio%2Flocked').expect(500);

    expect(res.body).toMatchObject({ success: false, error: 'permission denied' });
  });
});
