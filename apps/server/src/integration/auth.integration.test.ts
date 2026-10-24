import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Router } from 'express';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

// Isolated config dir — set before the dynamic db import so the module captures it.
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-auth-integration-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createApiRouteHelpers } = await import('../routes/api/context.js');
const { registerApiRoutes } = await import('../routes/api/registerApiRoutes.js');
const { createAuthRouter } = await import('../routes/api/auth.js');
const { requireAuth, requireRole } = await import('../routes/api/authMiddleware.js');
const { createUsersRouter } = await import('../routes/api/users.js');
const { createOrganizationsRouter } = await import('../routes/api/organizations.js');
const { createRolesRouter } = await import('../routes/api/roles.js');
const { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } =
  await import('../test-utils/sharedTestLoaders.js');

describe('Auth API integration (register + login + enforcement)', () => {
  let app: express.Express;
  const createdUserIds: string[] = [];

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
      getTtsModel: async () => undefined,
      getVideoModel: async () => undefined,
    } as any;

    registerApiRoutes(context, { loadShared: testLoadShared });
    app.use('/api/auth', createAuthRouter());

    // Mount the extracted users/organizations routers with the same owner/admin
    // guards that `createApiRouter` applies when auth is enforced.
    router.use('/users', requireAuth, requireRole('owner', 'admin'));
    router.use('/organizations', requireAuth, requireRole('owner', 'admin'));
    router.use('/roles', requireAuth, requireRole('owner', 'admin'));
    router.use('/users', createUsersRouter());
    router.use('/organizations', createOrganizationsRouter());
    router.use('/roles', createRolesRouter());

    app.use('/api', router);
  });

  afterAll(async () => {
    const token = (globalThis as any).__authToken as string | undefined;
    for (const id of createdUserIds) {
      try {
        await apiRequest(app).delete(`/api/users/${id}`).set('Authorization', `Bearer ${token}`);
      } catch {
        // ignore cleanup failures
      }
    }
    await cleanupIsolatedStore(configDir);
  });

  it('reports auth disabled and registration open on a fresh install', async () => {
    const res = await apiRequest(app).get('/api/auth/status').expect(200);
    expect(res.body.data).toEqual({
      enabled: false,
      hasUsers: false,
      registrationOpen: true,
      // The effective security policy is public in the two fields the sign-in
      // form needs, so the hint cannot promise what the server refuses.
      passwordMinLength: 8,
      passwordRequireMix: false,
    });
  });

  it('validates password length and email shape on a fresh install', async () => {
    const short = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Short', email: 'short@example.com', password: 'x' })
      .expect(400);
    expect(short.body.error).toMatch(/at least/);

    const badEmail = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Bad', email: 'not-an-email', password: 'password123' })
      .expect(400);
    expect(badEmail.body.error).toMatch(/valid email/);
  });

  it('bootstraps the first account as the owner and returns a bearer token', async () => {
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Ada Founder', email: 'ada@example.com', password: 'password123' })
      .expect(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.role).toBe('owner');
    expect(res.body.data.user.hasPassword).toBe(true);
    expect(res.body.data.user.passwordHash).toBeUndefined();
    createdUserIds.push(res.body.data.user.id);
    (globalThis as any).__authToken = res.body.data.token;

    const status = await apiRequest(app).get('/api/auth/status').expect(200);
    expect(status.body.data.enabled).toBe(true);
    expect(status.body.data.registrationOpen).toBe(false);
  });

  it('rejects duplicate registrations (even for an owner)', async () => {
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .set('Authorization', `Bearer ${(globalThis as any).__authToken}`)
      .send({ name: 'Dup', email: 'ada@example.com', password: 'password123' })
      .expect(409);
    expect(res.body.success).toBe(false);
  });

  it('rejects registrations without an owner session once auth is on', async () => {
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Stray', email: 'stray@example.com', password: 'password123' })
      .expect(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/owner or admin/);
  });

  it('an owner can register additional members', async () => {
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .set('Authorization', `Bearer ${(globalThis as any).__authToken}`)
      .send({ name: 'Rosie Member', email: 'rosie@example.com', password: 'password123' })
      .expect(201);
    expect(res.body.data.user.role).toBe('member');
    createdUserIds.push(res.body.data.user.id);
    const users = await apiRequest(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${(globalThis as any).__authToken}`)
      .expect(200);
    expect(users.body.data.length).toBe(2);
  });

  it('logs in with correct credentials and returns a fresh token', async () => {
    const ok = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ADA@example.com', password: 'password123' })
      .expect(200);
    expect(ok.body.data.token).toBeTruthy();
    expect(ok.body.data.user.email).toBe('ada@example.com');
    (globalThis as any).__secondToken = ok.body.data.token;

    await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'wrong-password' })
      .expect(401);
    await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' })
      .expect(401);
  });

  it('resolves the current user from /me', async () => {
    const me = await apiRequest(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${(globalThis as any).__authToken}`)
      .expect(200);
    expect(me.body.data.email).toBe('ada@example.com');
    expect(me.body.data.passwordHash).toBeUndefined();
  });

  it('password change revokes all previous sessions', async () => {
    const oldToken = (globalThis as any).__secondToken;
    const changed = await apiRequest(app)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${oldToken}`)
      .send({ currentPassword: 'password123', newPassword: 'a-new-password' })
      .expect(200);
    expect(changed.body.success).toBe(true);

    // The old token is dead after the change.
    await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`).expect(401);

    // The new password works.
    const login = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'a-new-password' })
      .expect(200);
    (globalThis as any).__authToken = login.body.data.token;
  });

  it('logout invalidates the current token', async () => {
    const token = (globalThis as any).__authToken;
    await apiRequest(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).expect(200);
    await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('gates admin surfaces (users/orgs/roles) behind auth and role', async () => {
    await apiRequest(app).get('/api/users').expect(401);
    await apiRequest(app).get('/api/organizations').expect(401);
    await apiRequest(app).get('/api/roles').expect(401);
    await apiRequest(app).get('/api/users').set('Authorization', 'Bearer garbage-token').expect(401);
    await apiRequest(app).get('/api/roles').set('Authorization', 'Bearer garbage-token').expect(401);
  });

  it('lets an owner read the seeded role matrix through the guard', async () => {
    // Re-authenticate: the previous test logged the owner out.
    const login = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'a-new-password' })
      .expect(200);

    const res = await apiRequest(app)
      .get('/api/roles')
      .set('Authorization', `Bearer ${login.body.data.token}`)
      .expect(200);

    expect((res.body.data as Array<{ name: string }>).map((role) => role.name)).toEqual([
      'owner',
      'admin',
      'member',
      'viewer',
    ]);
  });
});
