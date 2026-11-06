import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The third-party integrations collection, over the generic CRUD surface.
 *
 * It is a one-line wrapper (`createCrudRoutes('/', 'integrations')`), which is exactly why it needs
 * a suite: the behaviour lives *in the shared CRUD factory*, so this is where the route is proven to
 * be mounted with the right collection and the right rules — a name on create, a merge on update,
 * a 404 for an id nothing holds, and an activity row per write.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-integrations-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { createIntegrationsRouter } = await import('./integrations.js');
const { integrationRepository, activityRepository } = await import('../../services/repositories/index.js');

let app: Express;

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/integrations', createIntegrationsRouter());
});

beforeEach(() => {
  integrationRepository.replace([]);
  activityRepository.replace([]);
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** A minimal create body — the UI always sends a name. */
function draft(overrides: Record<string, unknown> = {}) {
  return { name: 'Linear', category: 'tracker', status: 'connected', ...overrides };
}

describe('/api/integrations', () => {
  it('creates a row, and records what happened', async () => {
    const res = await apiRequest(app).post('/api/integrations').send(draft()).expect(201);

    expect(res.body.data).toMatchObject({ name: 'Linear', category: 'tracker', status: 'connected' });
    expect(integrationRepository.list()).toHaveLength(1);
    // The activity row is how the directory's history reads; a silent create would leave a gap.
    expect(activityRepository.list()[0]).toMatchObject({ entityType: 'integrations' });
  });

  it('refuses a create with no name, naming the field', async () => {
    const res = await apiRequest(app).post('/api/integrations').send({ category: 'tracker' }).expect(400);

    expect(String(res.body.error)).toMatch(/name/i);
    expect(integrationRepository.list()).toEqual([]);
  });

  it('lists what is stored, newest row included', async () => {
    await apiRequest(app).post('/api/integrations').send(draft()).expect(201);
    await apiRequest(app)
      .post('/api/integrations')
      .send(draft({ name: 'Notion' }))
      .expect(201);

    const res = await apiRequest(app).get('/api/integrations').expect(200);

    expect((res.body.data as Array<{ name: string }>).map((row) => row.name).sort()).toEqual(['Linear', 'Notion']);
  });

  it('merges an update rather than replacing the row', async () => {
    const created = await apiRequest(app).post('/api/integrations').send(draft()).expect(201);
    const id = created.body.data.id as string;

    const updated = await apiRequest(app).put(`/api/integrations/${id}`).send({ status: 'disconnected' }).expect(200);

    // The name and category survive a status-only patch — the merge rule every panel relies on.
    expect(updated.body.data).toMatchObject({ name: 'Linear', category: 'tracker', status: 'disconnected' });
  });

  it('answers 404 for an id nothing holds', async () => {
    await apiRequest(app).get('/api/integrations/absent').expect(404);
    await apiRequest(app).put('/api/integrations/absent').send({ status: 'connected' }).expect(404);
  });

  it('deletes a row and reports it gone', async () => {
    const created = await apiRequest(app).post('/api/integrations').send(draft()).expect(201);
    const id = created.body.data.id as string;

    await apiRequest(app).delete(`/api/integrations/${id}`).expect(200);

    expect(integrationRepository.list()).toEqual([]);
    await apiRequest(app).get(`/api/integrations/${id}`).expect(404);
  });
});
