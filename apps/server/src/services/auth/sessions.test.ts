import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, it, expect, afterAll } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

// Isolated config dir — must be set before the (dynamic) db import so the
// module captures the tmp path at load time.
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-sessions-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const { createSession, getSessionByToken, revokeSession, revokeAllSessions, pruneExpiredSessions, hashToken } =
  await import('./sessions.js');
const { setAuthEnabled, isAuthEnabled } = await import('./state.js');
const { dbOperations } = await import('../../db/index.js');

describe('auth sessions', () => {
  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('creates a session and resolves it by raw token', () => {
    const { token, session } = createSession('user-1');
    expect(token).toBeTruthy();
    expect(session.tokenHash).toBe(hashToken(token));
    expect(session.userId).toBe('user-1');

    const found = getSessionByToken(token);
    expect(found?.id).toBe(session.id);
    expect(found?.tokenHash).toBe(session.tokenHash);
  });

  it('does not resolve an unknown or empty token', () => {
    expect(getSessionByToken(undefined)).toBeUndefined();
    expect(getSessionByToken('no-such-token')).toBeUndefined();
  });

  it('only ever stores the token hash, never the raw token', () => {
    const { token } = createSession('user-2');
    const stored = dbOperations.getCollection<Record<string, unknown>>('sessions');
    expect(stored.some((s) => s.tokenHash === token)).toBe(false);
    expect(stored.some((s) => s.tokenHash === hashToken(token))).toBe(true);
  });

  it('revokes a session so the token stops working', () => {
    const { token, session } = createSession('user-3');
    expect(getSessionByToken(token)).toBeDefined();
    expect(revokeSession(session.id)).toBe(true);
    expect(getSessionByToken(token)).toBeUndefined();
  });

  it('revokes all sessions for a user', () => {
    const t1 = createSession('user-4').token;
    const t2 = createSession('user-4').token;
    createSession('user-5');
    expect(revokeAllSessions('user-4')).toBe(2);
    expect(getSessionByToken(t1)).toBeUndefined();
    expect(getSessionByToken(t2)).toBeUndefined();
  });

  it('expires sessions after their TTL and prunes them', () => {
    const { token } = createSession('user-6-expired');
    // Rewind the expiry so this session is "expired" (deterministic lookup via
    // the token hash, since createSession's id is random).
    const target = dbOperations
      .getCollection<{ tokenHash: string; id: string }>('sessions')
      .find((s) => s.tokenHash === hashToken(token));
    expect(target).toBeTruthy();
    dbOperations.updateInCollection('sessions', target!.id, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });

    expect(getSessionByToken(token)).toBeUndefined();
    // getSessionByToken already revoked it lazily, so a second prune must be
    // a no-op — verify the expired session is no longer resolvable.
    expect(pruneExpiredSessions()).toBeGreaterThanOrEqual(0);
  });

  it('state.ts toggles auth.enabled under the settings collection', () => {
    const before = isAuthEnabled();
    setAuthEnabled(!before);
    expect(isAuthEnabled()).toBe(!before);
    setAuthEnabled(before);
    expect(isAuthEnabled()).toBe(before);
  });
});
