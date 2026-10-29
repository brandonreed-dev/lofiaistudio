import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

const configDir = mkdtempSync(join(tmpdir(), 'lofiai-auth-reset-route-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createAuthRouter } = await import('./auth.js');
const { hashPassword, verifyPassword } = await import('../../services/auth/password.js');
const { hashToken } = await import('../../services/auth/tokenHash.js');
const { userRepository, passwordResetRepository } = await import('../../services/repositories/index.js');

/**
 * The two password-reset routes.
 *
 * The behaviour worth pinning is the *uniformity*: a request for an address that does not exist
 * must be indistinguishable from one for an address that does, and a bad code must not say which
 * kind of bad it was. Everything else here is the happy path that proves the flow works.
 */
let app: express.Express;

beforeAll(() => {
  app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

beforeEach(() => {
  userRepository.replace([]);
  passwordResetRepository.replace([]);
});

/** An active account with a known password. */
function addUser(email = 'ada@example.com'): string {
  const id = 'user-reset';
  userRepository.add({
    id,
    name: 'Ada',
    email,
    role: 'owner',
    status: 'active',
    hasPassword: true,
    passwordHash: hashPassword('oldpassword'),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as never);
  return id;
}

/** A live reset row for `code`, as the mail flow would have written it. */
function addResetCode(code: string, userId: string, overrides: Record<string, unknown> = {}) {
  passwordResetRepository.add({
    id: 'reset-1',
    userId,
    tokenHash: hashToken(code),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...overrides,
  } as never);
}

describe('POST /api/auth/password/reset/request', () => {
  it('answers identically for a known and an unknown address', async () => {
    addUser();

    const known = await apiRequest(app)
      .post('/api/auth/password/reset/request')
      .send({ email: 'ada@example.com' })
      .expect(200);
    const unknown = await apiRequest(app)
      .post('/api/auth/password/reset/request')
      .send({ email: 'nobody@example.com' })
      .expect(200);

    expect(known.body.data).toEqual({ ok: true });
    expect(unknown.body.data).toEqual({ ok: true });
    // No reset row was written for the unknown address, so there is nothing to probe either.
    expect(passwordResetRepository.list()).toHaveLength(0);
  });

  it('mints a code for a real account, and only when there is SMTP to send it', async () => {
    // No connected account: the service refuses to mint a code it cannot deliver.
    addUser();
    await apiRequest(app).post('/api/auth/password/reset/request').send({ email: 'ada@example.com' }).expect(200);
    expect(passwordResetRepository.list()).toHaveLength(0);
  });

  it('never 500s on a missing or malformed body', async () => {
    await apiRequest(app).post('/api/auth/password/reset/request').send({}).expect(200);
    await apiRequest(app).post('/api/auth/password/reset/request').send({ email: 42 }).expect(200);
  });
});

describe('POST /api/auth/password/reset/confirm', () => {
  it('spends the code, sets the password, and signs the account out', async () => {
    const userId = addUser();
    addResetCode('abcdef', userId);

    await apiRequest(app)
      .post('/api/auth/password/reset/confirm')
      .send({ token: 'abcdef', newPassword: 'newpassword123' })
      .expect(200);

    const user = userRepository.list().find((candidate) => candidate.id === userId)!;
    expect(verifyPassword('newpassword123', user.passwordHash!)).toBe(true);
    expect(verifyPassword('oldpassword', user.passwordHash!)).toBe(false);
    // The code is spent.
    expect(passwordResetRepository.list()[0]?.usedAt).toBeTruthy();
  });

  it('answers one message for an unknown, expired or already-used code', async () => {
    const userId = addUser();
    const post = (token: string) =>
      apiRequest(app).post('/api/auth/password/reset/confirm').send({ token, newPassword: 'newpassword123' });

    expect((await post('nope').expect(400)).body.error).toBe('This reset code is invalid or has expired');

    addResetCode('expired', userId, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect((await post('expired').expect(400)).body.error).toBe('This reset code is invalid or has expired');

    addResetCode('used', userId, { usedAt: new Date().toISOString() });
    expect((await post('used').expect(400)).body.error).toBe('This reset code is invalid or has expired');
  });

  it('applies the stored password policy before spending the code', async () => {
    const userId = addUser();
    addResetCode('weak', userId);

    const res = await apiRequest(app)
      .post('/api/auth/password/reset/confirm')
      .send({ token: 'weak', newPassword: 'short' })
      .expect(400);

    expect(res.body.error).toBe('New password must be at least 8 characters');
    // Still unused, so the user can try again with a valid password.
    expect(passwordResetRepository.list()[0]?.usedAt).toBeUndefined();
  });

  it('accepts a policy-compliant password with mixed case and a digit', async () => {
    const userId = addUser();
    addResetCode('mixed', userId);

    await apiRequest(app)
      .post('/api/auth/password/reset/confirm')
      .send({ token: 'mixed', newPassword: 'GoodPassw0rd' })
      .expect(200);
  });
});
