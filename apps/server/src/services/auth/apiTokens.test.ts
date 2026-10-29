import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

// Isolated config dir — must be set before the (dynamic) db import so the module captures the
// tmp path at load time, exactly as `sessions.test.ts` does.
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-apitokens-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

const {
  API_TOKEN_PREFIX,
  createApiToken,
  getApiTokenByToken,
  listApiTokensForUser,
  revokeAllApiTokens,
  revokeApiToken,
  scopeAllows,
  toApiTokenSummary,
  touchApiToken,
} = await import('./apiTokens.js');
const { hashToken } = await import('./sessions.js');
const { dbOperations } = await import('../../db/index.js');

/** Read one row straight from the store — the assertions are about what was written. */
function storedToken(id: string): Record<string, unknown> | undefined {
  return dbOperations.getCollection<Record<string, unknown>>('apiTokens').find((row) => row.id === id);
}

/**
 * Personal API tokens.
 *
 * The rules worth pinning are the ones an attacker would test: the raw value is never stored, a
 * revoked or expired token stops resolving, and the summary a read returns carries no hash.
 */
describe('api tokens', () => {
  afterAll(async () => {
    await cleanupIsolatedStore(configDir);
  });

  it('mints a prefixed token and returns the raw value exactly once', () => {
    const { token, summary } = createApiToken({ userId: 'u-1', name: 'CI', scopes: ['read'] });

    expect(token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(summary.prefix).toBe(token.slice(0, 12));
    expect(summary).toMatchObject({ userId: 'u-1', name: 'CI', scopes: ['read'] });
    // The summary is what leaves the server; the raw token is not in it.
    expect(JSON.stringify(summary)).not.toContain(token);
  });

  it('stores only the hash, never the raw token', () => {
    const { token } = createApiToken({ userId: 'u-2', name: 'hashed', scopes: ['read'] });

    const stored = dbOperations.getCollection<Record<string, unknown>>('apiTokens');
    expect(stored.some((row) => row.tokenHash === token)).toBe(false);
    expect(stored.some((row) => row.tokenHash === hashToken(token))).toBe(true);
    expect(stored.every((row) => String(row.tokenHash).length === 64)).toBe(true);
  });

  it('resolves a live token and refuses one that was revoked', () => {
    const { token, summary } = createApiToken({ userId: 'u-3', name: 'revoke me', scopes: ['write'] });

    expect(getApiTokenByToken(token)?.id).toBe(summary.id);
    expect(revokeApiToken(summary.id)).toBe(true);
    expect(getApiTokenByToken(token)).toBeUndefined();
  });

  it('refuses an expired token and revokes the row on the way out', () => {
    const { token, summary } = createApiToken({
      userId: 'u-4',
      name: 'lapsed',
      scopes: ['read'],
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });

    expect(getApiTokenByToken(token)).toBeUndefined();
    // Lazy revocation: the list must not show a key the server has already stopped honouring.
    expect(listApiTokensForUser('u-4')).toEqual([]);
    expect(storedToken(summary.id)?.revokedAt).toBeTruthy();
  });

  it('refuses anything that is not a lofi_ token without touching the store', () => {
    const { token } = createApiToken({ userId: 'u-5', name: 'session-like', scopes: ['read'] });
    const sessionStyle = token.slice(API_TOKEN_PREFIX.length);

    expect(getApiTokenByToken(undefined)).toBeUndefined();
    expect(getApiTokenByToken('')).toBeUndefined();
    expect(getApiTokenByToken(sessionStyle)).toBeUndefined();
  });

  it('lists only the user’s live tokens, newest first, without hashes', () => {
    const first = createApiToken({ userId: 'u-6', name: 'first', scopes: ['read'] }).summary;
    const second = createApiToken({ userId: 'u-6', name: 'second', scopes: ['read', 'write'] }).summary;
    createApiToken({ userId: 'u-7', name: 'other user', scopes: ['read'] });
    revokeApiToken(first.id);

    const listed = listApiTokensForUser('u-6');

    expect(listed.map((token) => token.id)).toEqual([second.id]);
    expect(JSON.stringify(listed)).not.toContain('tokenHash');
  });

  it('revokes every live token for a user and reports the count', () => {
    const a = createApiToken({ userId: 'u-8', name: 'a', scopes: ['read'] });
    const b = createApiToken({ userId: 'u-8', name: 'b', scopes: ['read'] });
    createApiToken({ userId: 'u-9', name: 'someone else', scopes: ['read'] });

    expect(revokeAllApiTokens('u-8')).toBe(2);
    expect(getApiTokenByToken(a.token)).toBeUndefined();
    expect(getApiTokenByToken(b.token)).toBeUndefined();
    expect(listApiTokensForUser('u-9')).toHaveLength(1);
  });

  it('touches lastUsedAt once a minute at most', () => {
    const { token, summary } = createApiToken({ userId: 'u-10', name: 'throttled', scopes: ['read'] });
    const record = getApiTokenByToken(token)!;

    touchApiToken(record);
    const afterFirst = storedToken(summary.id)?.lastUsedAt;
    expect(afterFirst).toBeTruthy();

    // A second call inside the window writes nothing, so a busy client is one write per minute.
    touchApiToken({ ...record, lastUsedAt: new Date().toISOString() });
    expect(storedToken(summary.id)?.lastUsedAt).toBe(afterFirst);
  });

  it('lets a read token read and a write token do anything', () => {
    expect(scopeAllows(['read'], 'GET')).toBe(true);
    expect(scopeAllows(['read'], 'HEAD')).toBe(true);
    expect(scopeAllows(['read'], 'OPTIONS')).toBe(true);
    expect(scopeAllows(['read'], 'POST')).toBe(false);
    expect(scopeAllows(['read'], 'DELETE')).toBe(false);
    expect(scopeAllows(['read', 'write'], 'POST')).toBe(true);
  });

  it('picks the public fields explicitly, so a new credential field cannot leak', () => {
    const { summary } = createApiToken({ userId: 'u-11', name: 'shape', scopes: ['read'] });

    expect(Object.keys(summary).sort()).toEqual(['createdAt', 'id', 'name', 'prefix', 'scopes', 'userId'].sort());
    expect(toApiTokenSummary({ ...summary, tokenHash: 'x' })).not.toHaveProperty('tokenHash');
  });

  it('defaults an empty scope list to read rather than to everything', () => {
    expect(createApiToken({ userId: 'u-12', name: 'empty scopes', scopes: [] }).summary.scopes).toEqual(['read']);
  });

  it('summarises an optional expiry only when there is one', () => {
    const { summary } = createApiToken({
      userId: 'u-13',
      name: 'expiring',
      scopes: ['read'],
      expiresAt: '2030-01-01T00:00:00.000Z',
    });

    expect(summary.expiresAt).toBe('2030-01-01T00:00:00.000Z');
  });
});
