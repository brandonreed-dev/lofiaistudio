import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Router } from 'express';
import type { SessionSummary, UserSessionsResponse } from '@lofiaistudio/shared';
import { DEFAULT_SECURITY_POLICY } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The users route.
 *
 * Three things beyond the generic CRUD, and each is a rule rather than plumbing:
 * an invitation's expiry is **stamped from the policy** (the caller cannot set
 * it), the studio must stay administrable (never remove the last active
 * owner/admin, never remove or disable yourself), and a user's sessions can be
 * listed and revoked without the token hash ever leaving the server.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-users-route-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createAuthRouter } = await import('./auth.js');
const { createUsersRouter } = await import('./users.js');
const { requireAuth, requireRole } = await import('./authMiddleware.js');

let app: express.Express;
let ownerToken = '';
let ownerId = '';

beforeAll(async () => {
  app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter());

  const router = Router();
  router.use('/users', requireAuth, requireRole('owner', 'admin'));
  router.use('/users', createUsersRouter());
  app.use('/api', router);

  const res = await apiRequest(app)
    .post('/api/auth/register')
    .send({ name: 'Owner', email: 'owner@example.com', password: 'password123' })
    .expect(201);
  ownerToken = res.body.data.token;
  ownerId = res.body.data.user.id;
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** Create an account as the owner. */
function createUser(body: Record<string, unknown>) {
  return apiRequest(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name: 'Someone', role: 'member', status: 'active', provider: 'local', ...body });
}

describe('invitations', () => {
  it('stamps the expiry from the policy, and ignores one the caller supplies', async () => {
    const { saveSecurityPolicy } = await import('../../services/auth/index.js');
    saveSecurityPolicy({ ...DEFAULT_SECURITY_POLICY, inviteExpiryDays: 1 });

    const res = await createUser({
      email: 'invitee@example.com',
      status: 'invited',
      inviteExpiresAt: '2099-01-01T00:00:00.000Z',
    }).expect(201);

    const stamped = Date.parse(res.body.data.inviteExpiresAt) - Date.parse(res.body.data.createdAt);
    // A day, give or take the moment between the two stamps.
    expect(Math.abs(stamped - 24 * 60 * 60 * 1000)).toBeLessThan(1000);

    saveSecurityPolicy(DEFAULT_SECURITY_POLICY);
  });

  it('strips an expiry from an account that is not an invitation', async () => {
    const res = await createUser({
      email: 'active@example.com',
      status: 'active',
      inviteExpiresAt: '2099-01-01T00:00:00.000Z',
    }).expect(201);

    expect(res.body.data.inviteExpiresAt).toBeUndefined();
  });
});

describe('the validator', () => {
  it('refuses a role or status the rest of the app cannot compare against', async () => {
    await createUser({ email: 'role@example.com', role: 'superuser' }).expect(400);
    await createUser({ email: 'status@example.com', status: 'suspended' }).expect(400);
  });
});

describe('keeping the studio administrable', () => {
  it('refuses removing or disabling your own account', async () => {
    await apiRequest(app)
      .delete(`/api/users/${ownerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400)
      .expect((res) => expect(res.body.error).toMatch(/cannot remove your own account/));

    await apiRequest(app)
      .put(`/api/users/${ownerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'disabled' })
      .expect(400)
      .expect((res) => expect(res.body.error).toMatch(/cannot disable your own account/));
  });

  it('refuses demoting the last active admin', async () => {
    // The owner is the only admin, and demoting yourself is not covered by the
    // self rule — this is the rule that stops the studio losing its last admin.
    await apiRequest(app)
      .put(`/api/users/${ownerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: 'member' })
      .expect(400)
      .expect((res) => expect(res.body.error).toMatch(/last active owner or admin/));
  });

  it('allows demoting yourself once somebody else can administer, and the demotion takes effect at once', async () => {
    await createUser({ email: 'second-admin@example.com', role: 'admin' }).expect(201);

    await apiRequest(app)
      .put(`/api/users/${ownerId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ role: 'member' })
      .expect(200);

    // The same token now fails the role gate, because `requireRole` reads the live
    // row: a demoted admin does not keep admin access until their session ends.
    await apiRequest(app).get('/api/users').set('Authorization', `Bearer ${ownerToken}`).expect(403);

    // Restore through the repository: the owner cannot grant their own role back
    // (that is the point of the previous assertion), and the test needs an owner
    // for the rest of the file.
    const { userRepository } = await import('../../services/repositories/index.js');
    userRepository.update(ownerId, { role: 'owner' });
    await apiRequest(app).get('/api/users').set('Authorization', `Bearer ${ownerToken}`).expect(200);
  });

  it('allows removing another admin while the caller remains one', async () => {
    const temp = await createUser({ email: 'temp-admin@example.com', role: 'admin' }).expect(201);
    await apiRequest(app)
      .delete(`/api/users/${temp.body.data.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
  });
});

describe('sessions', () => {
  async function login(email: string): Promise<string> {
    const res = await apiRequest(app).post('/api/auth/login').send({ email, password: 'password123' }).expect(200);
    return res.body.data.token as string;
  }

  it('lists the live sessions without ever returning a token hash', async () => {
    const res = await apiRequest(app)
      .get(`/api/users/${ownerId}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const body = res.body.data as UserSessionsResponse;
    expect(body.sessions.length).toBeGreaterThan(0);
    // The caller's own session is marked, so the panel can say "this device".
    expect(body.currentSessionId).toBeTruthy();
    expect(body.sessions.some((session) => session.id === body.currentSessionId)).toBe(true);
    // Nothing credential-derived is serialized.
    expect(JSON.stringify(body)).not.toMatch(/tokenHash/i);

    const summary = body.sessions[0] as SessionSummary;
    expect(Object.keys(summary).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'lastActiveAt', 'userId'].sort());
  });

  it('revokes one session', async () => {
    await login('owner@example.com');

    const before = await apiRequest(app)
      .get(`/api/users/${ownerId}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const sessions = before.body.data.sessions as SessionSummary[];
    expect(sessions.length).toBeGreaterThanOrEqual(2);

    // Revoke the *other* session, so the caller keeps its own token.
    const current = before.body.data.currentSessionId as string;
    const target = sessions.find((session) => session.id !== current)!;
    await apiRequest(app)
      .post(`/api/users/${ownerId}/sessions/${target.id}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const after = await apiRequest(app)
      .get(`/api/users/${ownerId}/sessions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect((after.body.data.sessions as SessionSummary[]).some((session) => session.id === target.id)).toBe(false);
  });

  it('signs a user out everywhere', async () => {
    const second = await login('owner@example.com');

    const res = await apiRequest(app)
      .post(`/api/users/${ownerId}/sessions/revoke-all`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(res.body.data.revoked).toBeGreaterThan(0);

    // Every token is dead, including the second login.
    await apiRequest(app).get('/api/auth/me').set('Authorization', `Bearer ${second}`).expect(401);

    // Re-authenticate for the remaining tests.
    ownerToken = await login('owner@example.com');
  });

  it('404s for an unknown user or session', async () => {
    await apiRequest(app)
      .get('/api/users/does-not-exist/sessions')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
    await apiRequest(app)
      .post(`/api/users/${ownerId}/sessions/does-not-exist/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(404);
  });

  it('revokes a user’s sessions when the account is disabled', async () => {
    const member = await createUser({ email: 'temp-member@example.com' }).expect(201);
    const memberId = member.body.data.id as string;

    // A session created the way a sign-in would create one (the member has no
    // password, so it cannot sign in itself).
    const { createSession, getSessionByToken } = await import('../../services/auth/index.js');
    const { token } = createSession(memberId);
    expect(getSessionByToken(token)).toBeTruthy();

    await apiRequest(app)
      .put(`/api/users/${memberId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'disabled' })
      .expect(200);

    expect(getSessionByToken(token)).toBeUndefined();
  });
});

describe('API tokens', () => {
  /** The owner's token list, read through the API. */
  function listTokens() {
    return apiRequest(app).get(`/api/users/${ownerId}/tokens`).set('Authorization', `Bearer ${ownerToken}`);
  }

  it('mints a token, returns the raw value once, and never again', async () => {
    const created = await apiRequest(app)
      .post(`/api/users/${ownerId}/tokens`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'CI pipeline', scopes: ['read'] })
      .expect(200);

    const raw = created.body.data.token as string;
    expect(raw.startsWith('lofi_')).toBe(true);
    expect(created.body.data.summary).toMatchObject({ name: 'CI pipeline', scopes: ['read'] });
    expect(JSON.stringify(created.body.data.summary)).not.toContain(raw);

    const listed = await listTokens().expect(200);
    const rows = listed.body.data.tokens as Array<Record<string, unknown>>;
    expect(rows.some((row) => row.name === 'CI pipeline')).toBe(true);
    // The list carries the prefix and no hash; the raw value exists nowhere in a read.
    expect(JSON.stringify(rows)).not.toContain(raw);
    expect(JSON.stringify(rows)).not.toContain('tokenHash');
  });

  it('defaults to a read scope when none is asked for', async () => {
    const created = await apiRequest(app)
      .post(`/api/users/${ownerId}/tokens`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'defaults' })
      .expect(200);

    expect(created.body.data.summary.scopes).toEqual(['read']);
  });

  it('refuses a nameless token, an unknown scope and a malformed expiry', async () => {
    const post = (body: Record<string, unknown>) =>
      apiRequest(app).post(`/api/users/${ownerId}/tokens`).set('Authorization', `Bearer ${ownerToken}`).send(body);

    expect((await post({}).expect(400)).body.error).toBe('A token name is required');
    expect((await post({ name: 'x', scopes: [] }).expect(400)).body.error).toMatch(/non-empty array/);
    expect((await post({ name: 'x', scopes: ['admin'] }).expect(400)).body.error).toMatch(/Unknown scope: admin/);
    expect((await post({ name: 'x', expiresAt: 'soon' }).expect(400)).body.error).toMatch(/ISO date/);
    expect((await post({ name: 'x', expiresAt: 42 }).expect(400)).body.error).toMatch(/ISO date/);
  });

  it('revokes a token, after which it is gone from the list', async () => {
    const created = await apiRequest(app)
      .post(`/api/users/${ownerId}/tokens`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'revoke me', scopes: ['write'] })
      .expect(200);
    const id = created.body.data.summary.id as string;

    await apiRequest(app)
      .post(`/api/users/${ownerId}/tokens/${id}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(200);

    const listed = await listTokens().expect(200);
    expect((listed.body.data.tokens as Array<{ id: string }>).some((token) => token.id === id)).toBe(false);
  });

  it('404s an unknown token and an unknown user', async () => {
    expect(
      (
        await apiRequest(app)
          .post(`/api/users/${ownerId}/tokens/nope/revoke`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({})
          .expect(404)
      ).body.error,
    ).toBe('Token not found');

    expect(
      (await apiRequest(app).get('/api/users/absent/tokens').set('Authorization', `Bearer ${ownerToken}`).expect(404))
        .body.error,
    ).toBe('User not found');
  });
});
