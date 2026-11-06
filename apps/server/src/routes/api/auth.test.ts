import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The account routes, at the level a client sees them.
 *
 * `auth.integration.test.ts` covers the wiring; this suite pins the **contract** the panel and the
 * sign-in form depend on, and the three properties that are security decisions rather than
 * features:
 *
 * 1. the first account is the **owner**, and registering it is what turns auth on;
 * 2. once accounts exist, registration is **closed** unless an owner/admin asks;
 * 3. an unknown address and a wrong password are **indistinguishable** — one message, one status.
 *
 * A password never appears in a response, and a password change ends every session.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-auth-route-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

const { createAuthRouter } = await import('./auth.js');
const { setAuthEnabled } = await import('../../services/auth/state.js');
const { getSecurityPolicy, saveSecurityPolicy } = await import('../../services/auth/securityPolicy.js');
const { userRepository } = await import('../../services/repositories/index.js');

let app: express.Express;

const PASSWORD = 'correct horse 9';

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter());
});

beforeEach(() => {
  userRepository.replace([]);
  setAuthEnabled(false);
  // The policy is stored, so a lock-out set by one test would follow every later one.
  saveSecurityPolicy({ ...getSecurityPolicy(), lockoutAttempts: 0, lockoutMinutes: 0 });
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** Register the first account and hand back its token. */
async function bootstrapOwner(): Promise<string> {
  const res = await apiRequest(app)
    .post('/api/auth/register')
    .send({ name: 'Ada', email: 'ada@example.com', password: PASSWORD })
    .expect(201);

  return res.body.data.token as string;
}

/** Sign the bootstrapped owner in and hand back a fresh token. */
async function signIn(): Promise<string> {
  const res = await apiRequest(app)
    .post('/api/auth/login')
    .send({ email: 'ada@example.com', password: PASSWORD })
    .expect(200);

  return res.body.data.token as string;
}

describe('GET /api/auth/status', () => {
  it('reports an open, passwordless install on a fresh store', async () => {
    const res = await apiRequest(app).get('/api/auth/status').expect(200);

    expect(res.body.data).toMatchObject({ enabled: false, hasUsers: false, registrationOpen: true });
    // The form hints and validates with these two numbers, so they travel with the status.
    expect(res.body.data.passwordMinLength).toBeGreaterThanOrEqual(8);
    expect(typeof res.body.data.passwordRequireMix).toBe('boolean');
  });

  it('closes registration the moment the first account exists', async () => {
    await bootstrapOwner();

    const res = await apiRequest(app).get('/api/auth/status').expect(200);

    expect(res.body.data).toMatchObject({ enabled: true, hasUsers: true, registrationOpen: false });
  });
});

describe('POST /api/auth/register', () => {
  it('bootstraps the owner and never echoes the password', async () => {
    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ada@example.com', password: PASSWORD })
      .expect(201);

    expect(res.body.data.user).toMatchObject({ role: 'owner', email: 'ada@example.com', hasPassword: true });
    expect(res.body.data.token).toBeTruthy();
    // The whole body: neither the password nor its hash may travel back.
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
  });

  it('closes registration to a stranger once an account exists', async () => {
    await bootstrapOwner();

    const res = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Eve', email: 'eve@example.com', password: PASSWORD })
      .expect(403);

    expect(res.body.error).toBe('Registration is closed. Ask an owner or admin to create your account.');
  });

  it('lets an owner add a member while signed in', async () => {
    const token = await bootstrapOwner();

    const res = await apiRequest(app)
      .post('/api/auth/register')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Bob', email: 'bob@example.com', password: PASSWORD })
      .expect(201);

    expect(res.body.data.user.role).toBe('member');
  });

  it('refuses a duplicate address with a 409', async () => {
    await bootstrapOwner();

    const res = await apiRequest(app)
      .post('/api/auth/register')
      .set('Authorization', `Bearer ${await signIn()}`)
      .send({ name: 'Ada again', email: 'ada@example.com', password: PASSWORD })
      .expect(409);

    expect(res.body.error).toBe('An account with that email already exists');
  });

  it('names the field it refused', async () => {
    const badEmail = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'not-an-email', password: PASSWORD })
      .expect(400);
    expect(badEmail.body.error).toBe('A valid email address is required');

    const noName = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: '   ', email: 'ada@example.com', password: PASSWORD })
      .expect(400);
    expect(noName.body.error).toBe('A name is required');

    const weak = await apiRequest(app)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ada@example.com', password: 'x' })
      .expect(400);
    expect(weak.body.error).toMatch(/at least/);
  });
});

describe('POST /api/auth/login', () => {
  it('answers an unknown address and a wrong password identically', async () => {
    // No enumeration: the two failures must be indistinguishable, or the endpoint becomes an
    // address checker.
    await bootstrapOwner();

    const wrongPassword = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'not-the-password' })
      .expect(401);
    const unknownAddress = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD })
      .expect(401);

    expect(unknownAddress.body).toEqual(wrongPassword.body);
    expect(wrongPassword.body.error).toBe('Invalid email or password');
  });

  it('issues a session that /me accepts, and logout ends it', async () => {
    await bootstrapOwner();
    const token = await signIn();

    const me = await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
    expect(me.body.data.email).toBe('ada@example.com');

    await apiRequest(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).expect(200);

    // The same token is dead afterwards — a logout that left it usable would be theatre.
    await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
  });

  it('locks the account after the configured number of failures', async () => {
    await bootstrapOwner();
    saveSecurityPolicy({ ...getSecurityPolicy(), lockoutAttempts: 1, lockoutMinutes: 5 });

    await apiRequest(app).post('/api/auth/login').send({ email: 'ada@example.com', password: 'wrong' }).expect(401);

    const locked = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: PASSWORD })
      .expect(429);

    // Checked before the password, so even the right one is refused while the lock holds.
    expect(locked.body.error).toMatch(/locked for another \d+ minutes?/);
  });
});

describe('PUT /api/auth/password', () => {
  it('refuses a wrong current password and a weak new one, naming each', async () => {
    await bootstrapOwner();
    const token = await signIn();

    const wrongCurrent = await apiRequest(app)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'nope', newPassword: 'a much longer one 1' })
      .expect(400);
    expect(wrongCurrent.body.error).toBe('Current password is incorrect');

    const weak = await apiRequest(app)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'x' })
      .expect(400);
    expect(weak.body.error).toContain('New password');
  });

  it('changes the password and revokes every session with it', async () => {
    await bootstrapOwner();
    const token = await signIn();

    await apiRequest(app)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'a brand new secret 2' })
      .expect(200);

    // A leaked token must die with the password.
    await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`).expect(401);

    // …and the new password is the one that works.
    const res = await apiRequest(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'a brand new secret 2' })
      .expect(200);
    expect(res.body.data.token).toBeTruthy();
  });
});
