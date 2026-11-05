import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { socialCredentialFields, socialPlatformBlocker } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import type { SocialFetch } from './blueskyClient.js';

/**
 * The account service: storage, verification and secrets.
 *
 * The store is real (an isolated config dir) and the *network* is the injected seam, which
 * is the only combination that can prove the thing that matters: a credential is verified
 * before it is stored, stored encrypted, and never handed back in the clear.
 */
let service: typeof import('./socialAccountService.js');
let repo: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-social-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  service = await import('./socialAccountService.js');
  repo = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repo.socialAccountRepository.replace([]);
  repo.socialInboundRepository.replace([]);
  repo.socialPostRepository.replace([]);
});

/** A fetch double answering the two calls a Bluesky sign-in makes. */
function blueskyFetch(options: { session?: Record<string, unknown>; profile?: Record<string, unknown> } = {}) {
  const calls: string[] = [];
  const impl: SocialFetch = async (url) => {
    calls.push(url);
    const body = url.includes('createSession')
      ? (options.session ?? { accessJwt: 'jwt', refreshJwt: 'r', did: 'did:plc:abc', handle: 'lofi.bsky.social' })
      : (options.profile ?? { did: 'did:plc:abc', handle: 'lofi.bsky.social', followersCount: 1240 });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { impl, calls };
}

const BLUESKY_INPUT = { platform: 'bluesky' as const, handle: '@lofi.bsky.social', appSecret: 'abcd-efgh' };

describe('secret masking', () => {
  it('keeps a recognisable head and detects its own mask', () => {
    expect(service.maskSecret('abcdefghijklmnop')).toBe('abcde•••');
    expect(service.isMaskedSecret(service.maskSecret('abcdefghijklmnop'))).toBe(true);
    // Masking a mask is a no-op, so echoing one back cannot double up on the bullets.
    expect(service.maskSecret('abcde•••')).toBe('abcde•••');
    expect(service.isMaskedSecret('plain-token')).toBe(false);
  });
});

describe('testCredentials', () => {
  it('refuses a platform the union does not know, and an unimplemented one, without a request', async () => {
    const { impl, calls } = blueskyFetch();

    expect(await service.testCredentials({ platform: 'myspace' }, { fetchImpl: impl })).toMatchObject({
      success: false,
      error: 'Choose a platform first.',
    });
    // TikTok has no client, so its refusal is the blocker the tile shows.
    const tiktok = await service.testCredentials({ platform: 'tiktok' }, { fetchImpl: impl });
    expect(tiktok.success).toBe(false);
    // The *catalogue's* sentence, forwarded — not prose this test invents.
    expect(tiktok.error).toBe(socialPlatformBlocker('tiktok'));
    expect(calls).toHaveLength(0);
  });

  it('requires a handle and an app password', async () => {
    const { impl, calls } = blueskyFetch();

    expect(await service.testCredentials({ platform: 'bluesky', handle: '' }, { fetchImpl: impl })).toMatchObject({
      success: false,
      error: 'Enter the account handle.',
    });
    expect(
      await service.testCredentials({ platform: 'bluesky', handle: '@x', appSecret: '  ' }, { fetchImpl: impl }),
    ).toMatchObject({ success: false, error: 'Enter the app password.' });
    expect(calls).toHaveLength(0);
  });

  it('reports the identity and the follower count it read', async () => {
    const { impl } = blueskyFetch();

    expect(await service.testCredentials(BLUESKY_INPUT, { fetchImpl: impl })).toEqual({
      success: true,
      identity: '@lofi.bsky.social',
      followersCount: 1240,
    });
  });

  it('reads the credential names the connect dialog posts', async () => {
    /**
     * The dialog builds its body from the catalogue — one key per `spec.field` — so a credential
     * declared under one name and read under another is one the service never sees. That is exactly
     * how a correct Bluesky app password came back as “Enter the app password.”.
     */
    const draft: Record<string, string> = {};
    for (const spec of socialCredentialFields('bluesky')) {
      draft[spec.field] = spec.secret ? 'abcd-efgh' : '@lofi.bsky.social';
    }
    const { impl, calls } = blueskyFetch();

    expect(await service.testCredentials({ platform: 'bluesky', ...draft }, { fetchImpl: impl })).toMatchObject({
      success: true,
      identity: '@lofi.bsky.social',
    });
    // The platform was actually asked, which is what proves the password survived the round trip.
    expect(calls[0]).toContain('createSession');
  });

  it('reports the platform refusal with a hint that says what to fix', async () => {
    const impl: SocialFetch = async () =>
      new Response(JSON.stringify({ message: 'Invalid identifier or password' }), { status: 401 });

    const result = await service.testCredentials(BLUESKY_INPUT, { fetchImpl: impl });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Invalid identifier or password');
    expect(result.hint).toContain('app password is not your main password');
  });
});

describe('createAccount', () => {
  it('verifies first, then stores the app password encrypted', async () => {
    const { impl, calls } = blueskyFetch();

    const account = await service.createAccount(BLUESKY_INPUT, { fetchImpl: impl });

    // The platform was asked before anything was written.
    expect(calls[0]).toContain('createSession');
    expect(account).toMatchObject({
      platform: 'bluesky',
      handle: '@lofi.bsky.social',
      enabled: true,
      status: 'connected',
      followersCount: 1240,
    });

    // The returned row is masked; the stored row is ciphertext; neither is the plaintext.
    const stored = repo.socialAccountRepository.list()[0]!;
    expect(account.appSecret).toBe('abcd-•••');
    expect(stored.appSecret).toMatch(/^enc:v1:/);
    expect(JSON.stringify(account)).not.toContain('abcd-efgh');
    expect(JSON.stringify(stored)).not.toContain('abcd-efgh');
    // The ciphertext round-trips, which is what makes a later publish possible.
    expect(service.revealCredentials(stored).appSecret).toBe('abcd-efgh');
  });

  it('stores nothing when the platform refuses the credentials', async () => {
    const impl: SocialFetch = async () => new Response('{}', { status: 401 });

    await expect(service.createAccount(BLUESKY_INPUT, { fetchImpl: impl })).rejects.toThrow(/refused the credential/);
    expect(repo.socialAccountRepository.list()).toHaveLength(0);
  });

  it('names the failing field when a create arrives without a handle', async () => {
    const { impl } = blueskyFetch();

    await expect(service.createAccount({ platform: 'bluesky', appSecret: 'x' }, { fetchImpl: impl })).rejects.toThrow(
      /Enter the account handle/,
    );
  });

  it('stamps the project the account was connected in, once', async () => {
    const { impl } = blueskyFetch();

    const account = await service.createAccount({ ...BLUESKY_INPUT, projectId: 'project-aiclip' }, { fetchImpl: impl });

    // The account's project is what the Socials panel filters by, so it has to survive the round trip
    // through storage rather than living only on the response.
    expect(account.projectId).toBe('project-aiclip');
    expect(repo.socialAccountRepository.list()[0]?.projectId).toBe('project-aiclip');
    // Nothing to attribute when the caller had no scope, rather than an empty string to resolve later.
    expect(await service.createAccount({ ...BLUESKY_INPUT, projectId: '  ' }, { fetchImpl: impl })).not.toHaveProperty(
      'projectId',
    );
  });
});

describe('updateAccount', () => {
  it('leaves the stored ciphertext alone when the secret comes back masked or blank', async () => {
    const { impl } = blueskyFetch();
    const created = await service.createAccount(BLUESKY_INPUT, { fetchImpl: impl });
    const before = repo.socialAccountRepository.list()[0]!.appSecret;

    service.updateAccount(created.id, { name: 'Renamed', appSecret: created.appSecret });
    expect(repo.socialAccountRepository.list()[0]!.appSecret).toBe(before);
    expect(repo.socialAccountRepository.list()[0]!.name).toBe('Renamed');

    service.updateAccount(created.id, { appSecret: '' });
    expect(repo.socialAccountRepository.list()[0]!.appSecret).toBe(before);
  });

  it('replaces the ciphertext when a real secret is typed', async () => {
    const { impl } = blueskyFetch();
    const created = await service.createAccount(BLUESKY_INPUT, { fetchImpl: impl });
    const before = repo.socialAccountRepository.list()[0]!.appSecret;

    service.updateAccount(created.id, { appSecret: 'new-app-password' });

    const after = repo.socialAccountRepository.list()[0]!;
    expect(after.appSecret).not.toBe(before);
    expect(service.revealCredentials(after).appSecret).toBe('new-app-password');
  });

  it('cannot re-scope an account, however the patch spells it', async () => {
    const { impl } = blueskyFetch();
    const created = await service.createAccount({ ...BLUESKY_INPUT, projectId: 'project-aiclip' }, { fetchImpl: impl });

    // A rename is the moment a stale payload would move the account to whatever project the editor
    // happened to be scoped to, which is exactly what must not happen.
    service.updateAccount(created.id, { name: 'Renamed', projectId: 'project-lofiaistudio' });

    expect(repo.socialAccountRepository.list()[0]!.projectId).toBe('project-aiclip');
  });

  it('writes the switch, clears an instance URL, and answers undefined for an unknown id', async () => {
    const { impl } = blueskyFetch();
    const created = await service.createAccount(BLUESKY_INPUT, { fetchImpl: impl });

    service.updateAccount(created.id, { enabled: false });
    expect(repo.socialAccountRepository.list()[0]!.enabled).toBe(false);

    service.updateAccount(created.id, { instanceUrl: 'https://pds.example.com' });
    expect(repo.socialAccountRepository.list()[0]!.instanceUrl).toBe('https://pds.example.com');

    // An emptied value deletes the key — which `Patch`, not `Partial`, is what makes expressible.
    service.updateAccount(created.id, { instanceUrl: '' });
    expect('instanceUrl' in repo.socialAccountRepository.list()[0]!).toBe(false);

    expect(service.updateAccount('missing', { name: 'x' })).toBeUndefined();
  });

  it('marks a status and keeps the account that was there', async () => {
    const { impl } = blueskyFetch();
    const created = await service.createAccount(BLUESKY_INPUT, { fetchImpl: impl });

    service.markAccountStatus(created.id, 'needs_reauth', 'The token was revoked');

    expect(service.getAccount(created.id)).toMatchObject({
      status: 'needs_reauth',
      lastError: 'The token was revoked',
    });
    expect(service.removeAccount(created.id)).toBe(true);
    expect(service.removeAccount(created.id)).toBe(false);
    expect(service.getAccount(created.id)).toBeUndefined();
  });
});

describe('socialSummary', () => {
  it('counts rows as real zeros and sums only the reported audience', () => {
    expect(service.socialSummary()).toMatchObject({
      totalAccounts: 0,
      unreadInbound: 0,
      awaitingReply: 0,
      followers: 0,
      followersReportedBy: 0,
      scheduledPosts: 0,
    });

    repo.socialAccountRepository.add({
      id: 'a1',
      platform: 'bluesky',
      name: 'One',
      handle: '@one',
      enabled: true,
      status: 'connected',
      followersCount: 100,
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    });
    // An account that reports no follower count must not drag the sum or inflate coverage.
    repo.socialAccountRepository.add({
      id: 'a2',
      platform: 'reddit',
      name: 'Two',
      handle: 'u/two',
      enabled: false,
      status: 'needs_reauth',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    });
    repo.socialInboundRepository.add({
      id: 'i1',
      accountId: 'a1',
      platformMessageId: 'm1',
      kind: 'reply',
      author: 'Priya',
      body: 'hi',
      receivedAt: '2026-10-01T00:00:00.000Z',
      read: false,
    });
    repo.socialPostRepository.add({
      id: 'p1',
      name: 'Queued',
      body: 'b',
      targetAccountIds: ['a1'],
      status: 'scheduled',
      scheduledAt: '2026-11-01T10:00:00.000Z',
      results: [],
      origin: 'composer',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    });

    expect(service.socialSummary()).toMatchObject({
      totalAccounts: 2,
      connectedAccounts: 1,
      enabledAccounts: 1,
      unreadInbound: 1,
      awaitingReply: 1,
      followers: 100,
      followersReportedBy: 1,
      scheduledPosts: 1,
      nextScheduledAt: '2026-11-01T10:00:00.000Z',
    });
  });
});
