import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Router } from 'express';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

// Isolated config dir — set before the dynamic db import so the module captures it.
const configDir = mkdtempSync(join(tmpdir(), 'localai-users-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createApiRouteHelpers } = await import('../routes/api/context.js');
const { registerApiRoutes } = await import('../routes/api/registerApiRoutes.js');
const { createAuthRouter } = await import('../routes/api/auth.js');
const { requireAuth, requireRole } = await import('../routes/api/authMiddleware.js');
const { createUsersRouter } = await import('../routes/api/users.js');
const { createOrganizationsRouter } = await import('../routes/api/organizations.js');
const { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } = await import('../test-utils/sharedTestLoaders.js');

describe('Users API integration (auth-gated CRUD)', () => {
  let app: express.Express;
  let ownerToken = '';
  const createdIds: string[] = [];

  beforeAll(async () => {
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
    app.use('/api/auth', createAuthRouter());

    // Mount the extracted users/organizations routers with the same owner/admin
    // guards that `createApiRouter` applies when auth is enforced.
    router.use('/users', requireAuth, requireRole('owner', 'admin'));
    router.use('/organizations', requireAuth, requireRole('owner', 'admin'));
    router.use('/users', createUsersRouter());
    router.use('/organizations', createOrganizationsRouter());

    app.use('/api', router);

    // Bootstrap the owner so the auth-gated CRUD surface is reachable.
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Owner', email: 'owner@example.com', password: 'password123' })
      .expect(201);
    ownerToken = res.body.data.token;
  });

  afterAll(async () => {
    // Best-effort cleanup of users created by this suite.
    for (const id of createdIds) {
      try {
        await apiRequest(app).delete(`/api/users/${id}`).set('Authorization', `Bearer ${ownerToken}`);
      } catch {
        // ignore
      }
    }
    await cleanupIsolatedStore(configDir);
  });

  it('rejects unauthenticated access to the users collection', async () => {
    await apiRequest(app).get('/api/users').expect(401);
    await apiRequest(app).post('/api/users').send({ email: 'x@example.com' }).expect(401);
  });

  it('creates, lists, updates, and deletes a user as an owner', async () => {
    const create = await apiRequest(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: 'test@example.com', name: 'Test User', role: 'member', status: 'active', provider: 'local' })
      .expect(201);
    expect(create.body.success).toBe(true);
    const user = create.body.data;
    createdIds.push(user.id);
    expect(user.email).toBe('test@example.com');
    expect(user.createdAt).toBeTruthy();
    expect(user.updatedAt).toBeTruthy();

    const list = await apiRequest(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(list.body.success).toBe(true);
    expect(list.body.data.some((u: { id: string }) => u.id === user.id)).toBe(true);

    const update = await apiRequest(app)
      .put(`/api/users/${user.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Renamed Test User' })
      .expect(200);
    expect(update.body.data.name).toBe('Renamed Test User');

    await apiRequest(app)
      .delete(`/api/users/${user.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const index = createdIds.indexOf(user.id);
    if (index !== -1) createdIds.splice(index, 1);

    const after = await apiRequest(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(after.body.data.every((u: { id: string }) => u.id !== user.id)).toBe(true);
  });

  it('returns 404 when deleting a missing user', async () => {
    await apiRequest(app)
      .delete('/api/users/does-not-exist')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
  });
});