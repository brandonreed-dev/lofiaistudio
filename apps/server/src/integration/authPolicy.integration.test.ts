import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Router } from 'express';
import type { SecurityPolicy } from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * The security policy, enforced.
 *
 * A separate suite from `auth.integration.test.ts` because it **mutates the
 * policy** — and a suite that changes the rules every other auth test runs under
 * is a suite whose failures point at the wrong file. Each test here sets the
 * policy it needs and `beforeEach` restores the defaults.
 *
 * What is pinned is the *effect*, not the call: a password below the floor is
 * refused by the register route, an address outside the allowlist is refused, a
 * locked account is refused even with the right password, and a session's
 * `expiresAt` follows `sessionTtlDays`.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-auth-policy-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createApiRouteHelpers } = await import('../routes/api/context.js');
const { registerApiRoutes } = await import('../routes/api/registerApiRoutes.js');
const { createAuthRouter } = await import('../routes/api/auth.js');
const { requireAuth, requireRole } = await import('../routes/api/authMiddleware.js');
const { createUsersRouter } = await import('../routes/api/users.js');
const { makeFakeTextAdapter, makeFakeAdapterRegistry, testLoadShared } =
  await import('../test-utils/sharedTestLoaders.js');

describe('security policy enforcement', () => {
  let app: express.Express;
  let ownerToken = '';

  beforeAll(async () => {
    app = express();
    app.use(express.json());

    const router = Router();
    const helpers = createApiRouteHelpers(router);
    const context = {
      router,
      adapterRegistry: makeFakeAdapterRegistry(makeFakeTextAdapter()),
      ...helpers,
      runWorkflow: async () => ({ id: 'wf', trigger: 'test', status: 'completed' }),
      getTtsModel: async () => undefined,
      getVideoModel: async () => undefined,
    } as any;

    registerApiRoutes(context, { loadShared: testLoadShared });
    app.use('/api/auth', createAuthRouter());
    router.use('/users', requireAuth, requireRole('owner', 'admin'));
    router.use('/users', createUsersRouter());
    app.use('/api', router);

    // The bootstrap owner: the first account, so the register route is open.
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Owner', email: 'owner@example.com', password: 'password123' })
      .expect(201);
    ownerToken = res.body.data.token;
  });

  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  beforeEach(async () => {
    await setPolicy({});
    // The lock-out tests leave an account locked and a counter incremented, and
    // neither is part of the policy — so each test starts from a clean account.
    const { userRepository } = await import('../services/repositories/index.js');
    for (const user of userRepository.list()) {
      userRepository.update(user.id, { lockedUntil: undefined, failedLoginAttempts: 0 });
    }
  });

  /** Write the policy the next test needs (through the service, not the route). */
  async function setPolicy(patch: Partial<SecurityPolicy>): Promise<void> {
    const { saveSecurityPolicy } = await import('../services/auth/index.js');
    saveSecurityPolicy({ ...DEFAULT_SECURITY_POLICY, ...patch });
  }

  /**
   * POST /api/auth/register as the owner.
   *
   * Not `async`, so it returns supertest's chainable request and a test can assert
   * the status with `.expect(400)`.
   */
  function register(body: Record<string, unknown>) {
    return apiRequest(app)
      .post('/api/auth/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Someone', password: 'password123', ...body });
  }

  describe('password rules', () => {
    it('refuses a password below the stored minimum, and accepts one at it', async () => {
      await setPolicy({ passwordMinLength: 12 });

      const short = await register({ email: 'short@example.com', password: 'elevenchars' }).expect(400);
      expect(short.body.error).toBe('Password must be at least 12 characters');

      await register({ email: 'long@example.com', password: 'twelvechars!' }).expect(201);
    });

    it('applies the mix rule only when the policy asks for it', async () => {
      // The default policy has no mix rule, so letters-and-digits is enough.
      await register({ email: 'plain@example.com', password: 'password123' }).expect(201);

      await setPolicy({ passwordRequireMix: true });
      const noMix = await register({ email: 'nomix@example.com', password: 'password123' }).expect(400);
      expect(noMix.body.error).toMatch(/letter, a number and a symbol/);

      await register({ email: 'mixed@example.com', password: 'Password123!' }).expect(201);
    });

    it('publishes the effective minimum so the form cannot promise what the server refuses', async () => {
      await setPolicy({ passwordMinLength: 16, passwordRequireMix: true });

      const status = await apiRequest(app).get('/api/auth/status').expect(200);
      expect(status.body.data).toMatchObject({ passwordMinLength: 16, passwordRequireMix: true });
    });
  });

  describe('allowed email domains', () => {
    it('refuses a registration outside the allowlist and names it', async () => {
      await setPolicy({ allowedEmailDomains: ['example.com'] });

      const refused = await register({ email: 'ada@elsewhere.io' }).expect(403);
      expect(refused.body.error).toContain('example.com');

      await register({ email: 'ada@example.com' }).expect(201);
      // A subdomain of an allowed domain counts.
      await register({ email: 'grace@mail.example.com' }).expect(201);
    });
  });

  describe('session lifetime', () => {
    it('stamps a new session from the stored policy', async () => {
      await setPolicy({ sessionTtlDays: 1 });

      const login = await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(200);

      const { getSessionByToken } = await import('../services/auth/index.js');
      const session = getSessionByToken(login.body.data.token);
      expect(session).toBeTruthy();
      expect(Date.parse(session!.expiresAt) - Date.parse(session!.createdAt)).toBe(24 * 60 * 60 * 1000);
    });
  });

  describe('invitations', () => {
    /** Invite an address, then move its expiry to the past. */
    async function invite(email: string, opts: { expired: boolean }) {
      const res = await apiRequest(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Invitee', email, role: 'member', status: 'invited' })
        .expect(201);

      const { userRepository } = await import('../services/repositories/index.js');
      const past = new Date(Date.now() - 1000).toISOString();
      if (opts.expired) userRepository.update(res.body.data.id, { inviteExpiresAt: past });
      return res.body.data.id as string;
    }

    it('tells a would-be registrant that the invitation has expired', async () => {
      await invite('expired@example.com', { expired: true });

      // Sent as the owner: once accounts exist, registration requires an admin
      // session, and the duplicate-address message is what this test is about.
      const res = await apiRequest(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Late', email: 'expired@example.com', password: 'password123' })
        .expect(409);
      expect(res.body.error).toMatch(/expired invitation/);
    });

    it('distinguishes a pending invitation from an expired one', async () => {
      await invite('pending@example.com', { expired: false });

      const res = await apiRequest(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Early', email: 'pending@example.com', password: 'password123' })
        .expect(409);
      expect(res.body.error).toMatch(/pending invitation/);
    });

    it('still refuses an address that belongs to an active account', async () => {
      const res = await apiRequest(app)
        .post('/api/auth/register')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Dup', email: 'owner@example.com', password: 'password123' })
        .expect(409);
      expect(res.body.error).toMatch(/already exists/);
    });
  });

  describe('the audit log', () => {
    async function auditTypes(): Promise<string[]> {
      const { activityRepository } = await import('../services/repositories/index.js');
      return activityRepository.list().map((event) => event.type);
    }

    it('records sign-ins, failures and blocks, and never the password', async () => {
      await setPolicy({ lockoutAttempts: 1, lockoutMinutes: 15 });

      await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(200);
      await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'wrong-password' })
        .expect(401);
      // The first failure reached the threshold, so the account is now locked.
      await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(429);

      const types = await auditTypes();
      expect(types).toContain('auth.login.succeeded');
      expect(types).toContain('auth.login.failed');
      expect(types).toContain('auth.login.blocked');

      const { activityRepository } = await import('../services/repositories/index.js');
      const rows = JSON.stringify(activityRepository.list());
      expect(rows).not.toContain('password123');
      expect(rows).not.toContain('wrong-password');
    });

    it('records a registration and a password change', async () => {
      const login = await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(200);

      await apiRequest(app)
        .put('/api/auth/password')
        .set('Authorization', `Bearer ${login.body.data.token}`)
        .send({ currentPassword: 'password123', newPassword: 'password456' })
        .expect(200);

      const types = await auditTypes();
      expect(types).toContain('auth.register');
      expect(types).toContain('auth.password.changed');

      // Put the owner's password back so the file is repeatable.
      const again = await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password456' })
        .expect(200);
      await apiRequest(app)
        .put('/api/auth/password')
        .set('Authorization', `Bearer ${again.body.data.token}`)
        .send({ currentPassword: 'password456', newPassword: 'password123' })
        .expect(200);
    });
  });

  describe('lock-out', () => {
    it('is off by default, so a wrong password never locks the account', async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        await apiRequest(app)
          .post('/api/auth/login')
          .send({ email: 'owner@example.com', password: 'wrong' })
          .expect(401);
      }
      await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(200);
    });

    it('locks the account after the configured attempts and refuses even the right password', async () => {
      await setPolicy({ lockoutAttempts: 2, lockoutMinutes: 15 });

      await apiRequest(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'wrong' }).expect(401);
      await apiRequest(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'wrong' }).expect(401);

      // Locked *before* the password is checked, so the right one is refused too.
      const blocked = await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(429);
      expect(blocked.body.error).toMatch(/locked for another/);

      const { userRepository } = await import('../services/repositories/index.js');
      const owner = userRepository.list().find((user) => user.email === 'owner@example.com')!;
      expect(owner.lockedUntil).toBeTruthy();
      expect(Date.parse(owner.lockedUntil!)).toBeGreaterThan(Date.now());
    });

    it('clears the lock and the counter on a successful sign-in', async () => {
      await setPolicy({ lockoutAttempts: 2, lockoutMinutes: 15 });
      const { userRepository } = await import('../services/repositories/index.js');
      const owner = userRepository.list().find((user) => user.email === 'owner@example.com')!;

      // One failed attempt, then a lapsed lock, so the next sign-in is allowed.
      await apiRequest(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'wrong' }).expect(401);
      userRepository.update(owner.id, { lockedUntil: new Date(Date.now() - 1000).toISOString() });

      await apiRequest(app)
        .post('/api/auth/login')
        .send({ email: 'owner@example.com', password: 'password123' })
        .expect(200);

      const after = userRepository.list().find((user) => user.id === owner.id)!;
      expect(after.lockedUntil).toBeUndefined();
      expect(after.failedLoginAttempts).toBe(0);
    });
  });
});
