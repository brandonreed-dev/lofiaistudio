import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express, Request, Response } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the auth middleware.
 *
 * It was at 77.4% — the uncovered lines are the refusal paths, which are the whole
 * reason the file exists: a request with no token, a token that resolves to nothing, a
 * user who has since been disabled, and a role that is not allowed. Each is its own
 * status code and message, so each gets its own test.
 *
 * The session lookup is stubbed; the user repository is real, so the "account disabled"
 * path is exercised against the same store the rest of the app reads.
 */
const sessionMocks = vi.hoisted(() => ({
  getSessionByToken: vi.fn(),
  touchSession: vi.fn(),
}));

vi.mock('../../services/auth/sessions.js', () => sessionMocks);

let authMiddleware: typeof import('./authMiddleware.js');
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // The middleware reads the user repository; point the DB at a throwaway config dir
  // *before* importing (the db module resolves its path at import time).
  root = mkdtempSync(join(tmpdir(), 'lofi-authmw-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  authMiddleware = await import('./authMiddleware.js');
  repos = await import('../../services/repositories/index.js');

  // Three probes behind the middleware, each reporting what it can see on the request.
  app = express();
  app.get('/protected', authMiddleware.requireAuth, (req: Request, res: Response) => {
    const authenticated = req as { user?: { id: string }; sessionToken?: string; apiToken?: { scopes: string[] } };
    res.json({
      success: true,
      data: {
        userId: authenticated.user?.id,
        token: authenticated.sessionToken,
        scopes: authenticated.apiToken?.scopes,
      },
    });
  });
  // A mutating probe, so the read-only scope rule has somewhere to refuse.
  app.post('/protected', authMiddleware.requireAuth, (_req, res) => {
    res.json({ success: true, data: 'written' });
  });
  app.get('/admin', authMiddleware.requireAuth, authMiddleware.requireRole('owner', 'admin'), (_req, res) => {
    res.json({ success: true, data: 'allowed' });
  });
  app.get('/role-only', authMiddleware.requireRole('owner'), (_req, res) => {
    res.json({ success: true, data: 'allowed' });
  });
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  sessionMocks.getSessionByToken.mockReset();
  sessionMocks.touchSession.mockReset();
  repos.userRepository.replace([]);
});

/** Seeds an active user and returns it. */
function seedUser(id: string, overrides: Record<string, unknown> = {}) {
  const user = { id, email: `${id}@test`, name: id, role: 'user', status: 'active', ...overrides };
  repos.userRepository.add(user as never);
  return user;
}

/** A request carrying a bearer token. */
function withToken(url: string, token: string) {
  return apiRequest(app).get(url).set('Authorization', `Bearer ${token}`);
}

describe('bearerTokenFrom', () => {
  /** Calls the parser with the given header value, or none at all. */
  function parse(header?: string) {
    return authMiddleware.bearerTokenFrom({
      headers: header === undefined ? {} : { authorization: header },
    } as Request);
  }

  it('reads the token out of a well-formed bearer header', () => {
    expect(parse('Bearer abc123')).toBe('abc123');
  });

  it('accepts any casing of the scheme', () => {
    // RFC 7235 says the scheme is case-insensitive, and clients do send `bearer`.
    expect(parse('bearer abc123')).toBe('abc123');
    expect(parse('BEARER abc123')).toBe('abc123');
  });

  it('keeps spaces that are part of the token', () => {
    // The header is split on the *first* space and the rest rejoined, so a token with a
    // space in it survives rather than being truncated.
    expect(parse('Bearer a b c')).toBe('a b c');
  });

  it('returns undefined for a missing header', () => {
    expect(parse()).toBeUndefined();
  });

  it('returns undefined for a header with no token', () => {
    expect(parse('Bearer')).toBeUndefined();
    expect(parse('Bearer   ')).toBeUndefined();
  });

  it('returns undefined for a scheme that is not bearer', () => {
    // A Basic header must not be read as a bearer token.
    expect(parse('Basic abc123')).toBeUndefined();
  });
});

describe('requireAuth', () => {
  it('401s a request with no token at all', async () => {
    const res = await apiRequest(app).get('/protected').expect(401);

    expect(res.body).toMatchObject({ success: false, error: 'Authentication required' });
    expect(sessionMocks.getSessionByToken).not.toHaveBeenCalled();
  });

  it('401s a token that resolves to no session', async () => {
    sessionMocks.getSessionByToken.mockReturnValue(undefined);

    const res = await withToken('/protected', 'stale').expect(401);

    expect(res.body.error).toBe('Authentication required');
  });

  it('401s a session whose user no longer exists', async () => {
    sessionMocks.getSessionByToken.mockReturnValue({ id: 'sess-1', userId: 'ghost' });

    const res = await withToken('/protected', 'tok').expect(401);

    expect(res.body.error).toBe('Account not found or disabled');
  });

  it('401s a session whose user has been disabled', async () => {
    // The token is still valid; the account is not. Revoking access has to work without
    // hunting down every live session.
    seedUser('u1', { status: 'disabled' });
    sessionMocks.getSessionByToken.mockReturnValue({ id: 'sess-1', userId: 'u1' });

    const res = await withToken('/protected', 'tok').expect(401);

    expect(res.body.error).toBe('Account not found or disabled');
  });

  it('attaches the user and the raw token, and touches the session', async () => {
    seedUser('u1');
    sessionMocks.getSessionByToken.mockReturnValue({ id: 'sess-1', userId: 'u1' });

    const res = await withToken('/protected', 'tok-abc').expect(200);

    expect(res.body.data).toEqual({ userId: 'u1', token: 'tok-abc' });
    // The touch is what keeps an active session from expiring mid-use.
    expect(sessionMocks.touchSession).toHaveBeenCalledWith('sess-1');
  });
});

describe('requireRole', () => {
  it('401s when it runs without an authenticated user', async () => {
    // The middleware is documented as "must run after requireAuth"; this is what happens
    // when it does not.
    const res = await apiRequest(app).get('/role-only').expect(401);

    expect(res.body.error).toBe('Authentication required');
  });

  it('403s a role that is not allowed, naming the ones that are', async () => {
    seedUser('u1', { role: 'user' });
    sessionMocks.getSessionByToken.mockReturnValue({ id: 'sess-1', userId: 'u1' });

    const res = await withToken('/admin', 'tok').expect(403);

    expect(res.body.error).toBe('Requires role: owner or admin');
  });

  it('allows any one of the listed roles', async () => {
    seedUser('u1', { role: 'admin' });
    sessionMocks.getSessionByToken.mockReturnValue({ id: 'sess-1', userId: 'u1' });

    const res = await withToken('/admin', 'tok').expect(200);

    expect(res.body.data).toBe('allowed');
  });
});

describe('requireAuth — API tokens', () => {
  /** A live user row, so the middleware's status filter can pass. */
  function addUser(id: string, status: 'active' | 'disabled' = 'active') {
    repos.userRepository.add({
      id,
      name: `User ${id}`,
      email: `${id}@example.com`,
      role: 'member',
      status,
      hasPassword: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as never);
  }

  it('authenticates a request with a lofi_ token, and reports its scopes', async () => {
    addUser('token-user');
    const { createApiToken } = await import('../../services/auth/apiTokens.js');
    const { token } = createApiToken({ userId: 'token-user', name: 'script', scopes: ['read', 'write'] });

    const res = await apiRequest(app).get('/protected').set('Authorization', `Bearer ${token}`).expect(200);

    expect(res.body.data.userId).toBe('token-user');
    expect(res.body.data.scopes).toEqual(['read', 'write']);
  });

  it('refuses a write from a read-only token, naming the scopes it has', async () => {
    addUser('readonly-user');
    const { createApiToken } = await import('../../services/auth/apiTokens.js');
    const { token } = createApiToken({ userId: 'readonly-user', name: 'reader', scopes: ['read'] });

    // Reading is fine …
    await apiRequest(app).get('/protected').set('Authorization', `Bearer ${token}`).expect(200);
    // … writing is not, and the message says why rather than "authentication required".
    const res = await apiRequest(app).post('/protected').set('Authorization', `Bearer ${token}`).expect(403);

    expect(res.body.error).toBe('This API token is read-only (scopes: read)');
  });

  it('refuses a revoked or disabled-account token', async () => {
    addUser('revoked-user');
    addUser('disabled-token-user', 'disabled');
    const { createApiToken, revokeApiToken } = await import('../../services/auth/apiTokens.js');
    const revoked = createApiToken({ userId: 'revoked-user', name: 'gone', scopes: ['write'] });
    const disabled = createApiToken({ userId: 'disabled-token-user', name: 'off', scopes: ['write'] });
    revokeApiToken(revoked.summary.id);

    await apiRequest(app).get('/protected').set('Authorization', `Bearer ${revoked.token}`).expect(401);
    // A valid token for an account that has since been disabled is refused by the user lookup.
    const res = await apiRequest(app).get('/protected').set('Authorization', `Bearer ${disabled.token}`).expect(401);
    expect(res.body.error).toBe('Account not found or disabled');
  });

  it('still refuses a token that is not a session and not a lofi_ token', async () => {
    await apiRequest(app).get('/protected').set('Authorization', 'Bearer just-a-string').expect(401);
  });
});
