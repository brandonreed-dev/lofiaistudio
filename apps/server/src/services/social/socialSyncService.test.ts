import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SocialAccount, SocialInboundItem } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import type { SocialFetch } from './blueskyClient.js';

/**
 * The inbound pass.
 *
 * A real store and an injected network, because what matters is what ends up stored: an item appears
 * **once** however many times a pass runs, an audience snapshot only exists where the platform reports
 * one, and a refused credential marks the account rather than only the pass.
 */
let service: typeof import('./socialSyncService.js');
let accounts: typeof import('./socialAccountService.js');
let repo: typeof import('../repositories/index.js');
let cloudKeys: typeof import('../cloudKeys.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-social-sync-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  service = await import('./socialSyncService.js');
  accounts = await import('./socialAccountService.js');
  repo = await import('../repositories/index.js');
  cloudKeys = await import('../cloudKeys.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repo.socialAccountRepository.replace([]);
  repo.socialInboundRepository.replace([]);
  repo.socialMetricsRepository.replace([]);
  repo.socialPostRepository.replace([]);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** A fetch double for Bluesky's four calls, with one notification. */
function blueskyNetwork(
  options: { notifications?: unknown[]; followersCount?: number; engagementFail?: boolean } = {},
) {
  const calls: string[] = [];
  const impl: SocialFetch = async (url) => {
    calls.push(url);
    if (url.includes('com.atproto.server.createSession')) {
      return json({ accessJwt: 'jwt', refreshJwt: 'r', did: 'did:plc:abc', handle: 'lofi.bsky.social' });
    }
    if (url.includes('getProfile')) {
      return json({ did: 'did:plc:abc', handle: 'lofi.bsky.social', followersCount: options.followersCount ?? 1240 });
    }
    if (url.includes('listNotifications')) {
      return json({
        notifications: options.notifications ?? [
          {
            uri: 'at://did:plc:abc/app.bsky.feed.post/reply-1',
            reason: 'reply',
            indexedAt: '2026-10-29T09:00:00.000Z',
            author: { handle: 'priya.bsky.social', displayName: 'Priya' },
            record: { text: 'Great release!' },
          },
        ],
      });
    }
    if (url.includes('getPosts')) {
      return options.engagementFail ? json({}, 500) : json({ posts: [{ uri: 'at://post-1', likeCount: 7 }] });
    }
    return json({}, 404);
  };
  return { impl, calls };
}

function blueskyAccount(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'bsky',
    platform: 'bluesky',
    name: 'LoFi',
    handle: 'lofi.bsky.social',
    enabled: true,
    status: 'connected',
    externalId: 'did:plc:abc',
    appSecret: cloudKeys.encrypt('abcd-efgh'),
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('freshInbound', () => {
  const item = (accountId: string, platformMessageId: string): SocialInboundItem => ({
    id: `${accountId}-${platformMessageId}`,
    accountId,
    platformMessageId,
    kind: 'reply',
    author: 'x',
    body: 'hi',
    receivedAt: '2026-10-29T09:00:00.000Z',
    read: false,
  });

  it('drops anything already stored, per account', () => {
    const existing = [item('a1', 'm1')];
    // The same platform id under a *different* account is a different item.
    const incoming = [item('a1', 'm1'), item('a1', 'm2'), item('a2', 'm1')];

    expect(service.freshInbound(existing, incoming).map((entry) => entry.id)).toEqual(['a1-m2', 'a2-m1']);
  });

  it('keeps everything on a first pass', () => {
    expect(service.freshInbound([], [item('a1', 'm1')])).toHaveLength(1);
  });
});

describe('dueAccounts', () => {
  const now = new Date('2026-10-29T12:00:00.000Z');

  it('visits an enabled account that has never synced or is past the interval', () => {
    const due = service.dueAccounts(
      [
        blueskyAccount({ id: 'never' }),
        blueskyAccount({ id: 'stale', lastSyncAt: '2026-10-29T11:00:00.000Z' }),
        blueskyAccount({ id: 'fresh', lastSyncAt: '2026-10-29T11:55:00.000Z' }),
      ],
      now,
    );

    expect(due.map((account) => account.id)).toEqual(['never', 'stale']);
  });

  it('never visits a paused account, however stale it is', () => {
    expect(service.dueAccounts([blueskyAccount({ enabled: false })], now)).toEqual([]);
  });

  it('treats an unreadable timestamp as "never synced" rather than "never again"', () => {
    expect(service.dueAccounts([blueskyAccount({ lastSyncAt: 'not-a-date' })], now)).toHaveLength(1);
  });
});

describe('syncAccount', () => {
  it('stores a new inbound item once, records the audience, and marks the account', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);
    const { impl } = blueskyNetwork();

    const result = await service.syncAccount(account, { fetchImpl: impl });

    expect(result).toMatchObject({ ok: true, newInbound: 1, followersCount: 1240 });
    const stored = repo.socialInboundRepository.list();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      accountId: 'bsky',
      platformMessageId: 'at://did:plc:abc/app.bsky.feed.post/reply-1',
      kind: 'reply',
      author: 'Priya',
      body: 'Great release!',
      read: false,
    });
    // A snapshot per pass is what gives the growth chart real points.
    expect(repo.socialMetricsRepository.list()[0]).toMatchObject({ accountId: 'bsky', followers: 1240 });
    expect(accounts.getAccount('bsky')).toMatchObject({ status: 'connected', followersCount: 1240 });
  });

  it('adds nothing on a second pass over the same items', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);

    await service.syncAccount(account, { fetchImpl: blueskyNetwork().impl });
    const second = await service.syncAccount(account, { fetchImpl: blueskyNetwork().impl });

    // The platform re-delivers what it did not see acknowledged; the feed must not double.
    expect(second.newInbound).toBe(0);
    expect(repo.socialInboundRepository.list()).toHaveLength(1);
  });

  it('refuses to sync a paused account', async () => {
    const result = await service.syncAccount(blueskyAccount({ enabled: false }), { fetchImpl: blueskyNetwork().impl });

    expect(result).toMatchObject({ ok: false, newInbound: 0 });
    expect(result.error).toContain('paused');
  });

  it('marks the account as needing a sign-in when the credential is refused', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);
    const impl: SocialFetch = async () => json({ message: 'Invalid identifier or password' }, 401);

    const result = await service.syncAccount(account, { fetchImpl: impl });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('Invalid identifier or password');
    // The card has to say so, not only the result.
    expect(accounts.getAccount('bsky')?.status).toBe('needs_reauth');
  });

  it('records a non-credential failure as an error and keeps the reason', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);
    const impl: SocialFetch = async () => json({}, 500);

    const result = await service.syncAccount(account, { fetchImpl: impl });

    expect(result.ok).toBe(false);
    expect(accounts.getAccount('bsky')?.status).toBe('error');
  });

  it('re-reads engagement for a post it published, by the platform id it kept', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);
    repo.socialPostRepository.add({
      id: 'p1',
      name: 'Release notes',
      body: 'v0.2',
      targetAccountIds: ['bsky'],
      status: 'published',
      results: [
        {
          accountId: 'bsky',
          status: 'published',
          externalUrl: 'https://bsky.app/profile/lofi.bsky.social/post/1',
          externalId: 'at://post-1',
          at: '2026-10-28T09:00:00.000Z',
        },
      ],
      origin: 'composer',
      createdAt: '2026-10-28T08:00:00.000Z',
      updatedAt: '2026-10-28T08:00:00.000Z',
    });

    const { impl, calls } = blueskyNetwork();
    await service.syncAccount(account, { fetchImpl: impl });

    // The AT-URI travels as the query, which is why publishing keeps it beside the URL.
    expect(calls.some((url) => url.includes('getPosts') && url.includes('at%3A%2F%2Fpost-1'))).toBe(true);
    expect(repo.socialPostRepository.list()[0]?.results[0]?.engagement).toEqual({ likes: 7, replies: 0, reposts: 0 });
  });

  it('does not fail the pass when the engagement read fails', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.replace([account]);
    repo.socialPostRepository.add({
      id: 'p1',
      name: 'Release notes',
      body: 'v0.2',
      targetAccountIds: ['bsky'],
      status: 'published',
      results: [{ accountId: 'bsky', status: 'published', externalId: 'at://post-1', at: '2026-10-28T09:00:00.000Z' }],
      origin: 'composer',
      createdAt: '2026-10-28T08:00:00.000Z',
      updatedAt: '2026-10-28T08:00:00.000Z',
    });

    // The inbound items are the point of the pass; a metrics read failing is not a reason to lose them.
    const result = await service.syncAccount(account, { fetchImpl: blueskyNetwork({ engagementFail: true }).impl });

    expect(result.ok).toBe(false);
    expect(repo.socialInboundRepository.list()).toHaveLength(1);
  });
});

describe('syncAll', () => {
  it('visits every enabled account and reports one result each', async () => {
    repo.socialAccountRepository.replace([
      blueskyAccount(),
      blueskyAccount({ id: 'b2', name: 'Second' }),
      blueskyAccount({ id: 'off', enabled: false }),
    ]);

    const results = await service.syncAll({ fetchImpl: blueskyNetwork().impl });

    expect(results.map((result) => result.accountId)).toEqual(['bsky', 'b2']);
    expect(results.every((result) => result.ok)).toBe(true);
  });
});
