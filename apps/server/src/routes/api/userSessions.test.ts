import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the whole-collection session read.
 *
 * It was at 33%. The Users panel's "Active sessions" figure reads this instead of asking
 * once per account, so what is pinned here is that it lists every account's live sessions
 * newest-first **and** that it never serializes a token hash — the rows go through the same
 * `toSessionSummary` pick the per-user route uses.
 */
let createUserSessionsRouter: typeof import('./userSessions.js').createUserSessionsRouter;
let auth: typeof import('../../services/auth/index.js');
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-user-sessions-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createUserSessionsRouter } = await import('./userSessions.js'));
  auth = await import('../../services/auth/index.js');
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/userSessions', createUserSessionsRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

function seedUser(id: string) {
  repos.userRepository.add({
    id,
    name: `User ${id}`,
    email: `${id}@test`,
    role: 'member',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as never);
}

describe('GET /api/userSessions', () => {
  it('lists every account’s sessions, newest activity first', async () => {
    seedUser('u1');
    seedUser('u2');
    const older = auth.createSession('u1').session;
    const newer = auth.createSession('u2').session;
    // Pin the timestamps rather than relying on two calls inside the same millisecond.
    repos.sessionRepository.update(older.id, { lastActiveAt: '2026-01-01T00:00:00.000Z' } as never);
    repos.sessionRepository.update(newer.id, { lastActiveAt: '2026-06-01T00:00:00.000Z' } as never);

    const res = await apiRequest(app).get('/api/userSessions').expect(200);

    const sessions = res.body.data.sessions as Array<Record<string, unknown>>;
    expect(sessions.map((session) => session.userId)).toEqual(['u2', 'u1']);
    expect(sessions[0]).toMatchObject({ userId: 'u2', lastActiveAt: '2026-06-01T00:00:00.000Z' });
  });

  it('leaves out a revoked or expired session', async () => {
    // The figure is "active sessions", so a row nobody can revoke any more must not inflate it.
    const revoked = auth.createSession('u1').session;
    const expired = auth.createSession('u1').session;
    repos.sessionRepository.update(revoked.id, { revokedAt: '2026-06-01T00:00:00.000Z' } as never);
    repos.sessionRepository.update(expired.id, { expiresAt: '2020-01-01T00:00:00.000Z' } as never);

    const res = await apiRequest(app).get('/api/userSessions').expect(200);

    const ids = (res.body.data.sessions as Array<{ id: string }>).map((session) => session.id);
    expect(ids).not.toContain(revoked.id);
    expect(ids).not.toContain(expired.id);
  });

  it('never serializes a token hash', async () => {
    // The whole point of the read being safe to expose: the row is a summary, not the
    // stored session.
    const res = await apiRequest(app).get('/api/userSessions').expect(200);

    expect(JSON.stringify(res.body)).not.toContain('tokenHash');
    expect(repos.sessionRepository.list()[0]?.tokenHash).toBeTruthy();
  });

  it('answers with an empty list when nobody is signed in', async () => {
    repos.sessionRepository.replace([]);

    const res = await apiRequest(app).get('/api/userSessions').expect(200);

    expect(res.body.data).toEqual({ sessions: [] });
  });

  it('reports a repository failure in the standard envelope', async () => {
    const spy = vi.spyOn(repos.userRepository, 'list').mockImplementationOnce(() => {
      throw new Error('store unavailable');
    });

    const res = await apiRequest(app).get('/api/userSessions').expect(500);

    expect(res.body.error).toBe('store unavailable');
    spy.mockRestore();
  });
});
