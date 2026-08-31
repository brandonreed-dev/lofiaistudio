import express from 'express';
import request from 'supertest';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Router } from 'express';
import { createApiRouteHelpers } from '../routes/api/context.js';
import { registerApiRoutes } from '../routes/api/registerApiRoutes.js';
import { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } from '../test-utils/sharedTestLoaders.js';

describe('Users API integration (registerApiRoutes)', () => {
  let app: express.Express;
  const createdIds: string[] = [];

  beforeAll(() => {
    app = express();
    app.use(express.json());

    const router = Router();
    const helpers = createApiRouteHelpers(router);

    const fakeAdapter = makeFakeTextAdapter();
    const fakeRegistry = makeFakeAdapterRegistry(fakeAdapter);

    const context = {
      router,
      adapterRegistry: fakeRegistry,
      ...helpers,
      runWorkflow: async () => ({ id: 'wf', trigger: 'test', status: 'completed' }),
      getAudioModel: async () => undefined,
      getVideoModel: async () => undefined,
    } as any;

    registerApiRoutes(context, { loadShared: testLoadShared });
    app.use('/api', router);
  });

  afterAll(async () => {
    // Best-effort cleanup of users created by this suite.
    for (const id of createdIds) {
      try {
        await request(app).delete(`/api/users/${id}`);
      } catch {
        // ignore
      }
    }
  });

  it('creates, lists, updates, and deletes a user', async () => {
    const create = await request(app)
      .post('/api/users')
      .send({ email: 'test@example.com', name: 'Test User', role: 'member', status: 'active', provider: 'local' })
      .expect(201);
    expect(create.body.success).toBe(true);
    const user = create.body.data;
    createdIds.push(user.id);
    expect(user.email).toBe('test@example.com');
    expect(user.createdAt).toBeTruthy();
    expect(user.updatedAt).toBeTruthy();

    const list = await request(app).get('/api/users').expect(200);
    expect(list.body.success).toBe(true);
    expect(list.body.data.some((u: { id: string }) => u.id === user.id)).toBe(true);

    const update = await request(app)
      .put(`/api/users/${user.id}`)
      .send({ name: 'Renamed Test User' })
      .expect(200);
    expect(update.body.data.name).toBe('Renamed Test User');

    await request(app).delete(`/api/users/${user.id}`).expect(200);
    const index = createdIds.indexOf(user.id);
    if (index !== -1) createdIds.splice(index, 1);

    const after = await request(app).get('/api/users').expect(200);
    expect(after.body.data.every((u: { id: string }) => u.id !== user.id)).toBe(true);
  });

  it('returns 404 when deleting a missing user', async () => {
    await request(app).delete('/api/users/does-not-exist').expect(404);
  });
});