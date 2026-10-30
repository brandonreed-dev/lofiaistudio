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

describe('the platforms whose answers differ', () => {
  function redditNetwork(children: unknown[]) {
    const impl: SocialFetch = async (url) => {
      if (url.includes('access_token')) return json({ access_token: 'r-token', expires_in: 3600 });
      if (url.includes('/message/inbox')) return json({ data: { children } });
      return json({}, 404);
    };
    return { impl };
  }

  function redditAccount(overrides: Partial<SocialAccount> = {}): SocialAccount {
    return {
      id: 'rdt',
      platform: 'reddit',
      name: 'LoFi on Reddit',
      handle: 'lofi',
      clientId: 'client-id',
      enabled: true,
      status: 'connected',
      appSecret: cloudKeys.encrypt('client-secret'),
      refreshToken: cloudKeys.encrypt('refresh-token'),
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('stores a Reddit inbox and records no audience, because karma is not followers', async () => {
    // Reddit reports karma, so a follower snapshot would be a fabricated number.
    const account = redditAccount();
    repo.socialAccountRepository.add(account);

    const result = await service.syncAccount(account, {
      fetchImpl: redditNetwork([
        {
          data: {
            name: 't4_dm1',
            body: 'hello there',
            author: 'someone',
            created_utc: 1_700_000_000,
            permalink: '/r/x/1',
          },
        },
        { data: { name: 't1_c1', body: 'nice track' } },
      ]).impl,
    });

    expect(result).toMatchObject({ ok: true, newInbound: 2 });
    expect(result.followersCount).toBeUndefined();
    expect(
      repo.socialInboundRepository
        .list()
        .map((item) => item.kind)
        .sort(),
    ).toEqual(['comment', 'dm']);
    const dm = repo.socialInboundRepository.list().find((item) => item.platformMessageId === 't4_dm1');
    expect(dm?.externalUrl).toBe('https://www.reddit.com/r/x/1');
    expect(repo.socialMetricsRepository.list()).toEqual([]);
    // The account is marked connected by the pass, and its last sync time is a real clock.
    const updated = repo.socialAccountRepository.list().find((row) => row.id === 'rdt');
    expect(updated?.status).toBe('connected');
    expect(Number.isFinite(Date.parse(String(updated?.lastSyncAt)))).toBe(true);
  });

  it('records X audience without waiting for inbound, which this build cannot read', async () => {
    const account: SocialAccount = {
      id: 'x1',
      platform: 'x',
      name: 'LoFi on X',
      handle: 'lofi',
      clientId: 'consumer-key',
      enabled: true,
      status: 'connected',
      accessToken: cloudKeys.encrypt('token'),
      tokenSecret: cloudKeys.encrypt('token-secret'),
      appSecret: cloudKeys.encrypt('consumer-secret'),
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
    };
    repo.socialAccountRepository.add(account);

    const impl: SocialFetch = async (url) => {
      if (url.includes('/2/users/me')) {
        return json({ data: { id: 'u1', username: 'lofi', public_metrics: { followers_count: 42 } } });
      }
      return json({}, 404);
    };

    const result = await service.syncAccount(account, { fetchImpl: impl });

    expect(result).toMatchObject({ ok: true, newInbound: 0, followersCount: 42 });
    expect(repo.socialMetricsRepository.list()).toHaveLength(1);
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

describe('the optional fields a notification may or may not carry', () => {
  it('projects a mention, a missing timestamp and the optional fields', async () => {
    const account = blueskyAccount({ instanceUrl: 'https://pds.example' });
    repo.socialAccountRepository.add(account);

    const result = await service.syncAccount(account, {
      fetchImpl: blueskyNetwork({
        notifications: [
          {
            uri: 'at://m1',
            reason: 'mention',
            author: { handle: 'kai.bsky.social' },
            record: { text: 'hi' },
            url: 'https://bsky.app/profile/x/post/1',
            replyTo: { uri: 'at://parent' },
          },
        ],
      }).impl,
    });

    expect(result).toMatchObject({ ok: true, newInbound: 1 });
    const stored = repo.socialInboundRepository.list()[0];
    // A mention is a mention; only a reply is a reply.
    expect(stored?.kind).toBe('mention');
    // The client builds the public URL from the author and the record, not from a `url` field.
    expect(stored?.externalUrl).toContain('bsky.app/profile/kai.bsky.social');
    // No `indexedAt` from the platform: the pass stamps its own time rather than writing nothing.
    expect(Number.isFinite(Date.parse(String(stored?.receivedAt)))).toBe(true);
    // The client does not carry a `replyTo` on the inbound side (it is a *publish* field), so the
    // sync's optional spread stays absent rather than inventing a thread.
    expect(stored?.replyTo).toBeUndefined();
  });

  it('records no audience when the platform does not report a count', async () => {
    const account = blueskyAccount();
    repo.socialAccountRepository.add(account);

    const impl: SocialFetch = async (url) => {
      if (url.includes('com.atproto.server.createSession')) return json({ accessJwt: 'jwt', did: 'did:plc:abc' });
      if (url.includes('getProfile')) return json({ did: 'did:plc:abc', handle: 'lofi.bsky.social' });
      if (url.includes('listNotifications')) return json({ notifications: [] });
      return json({}, 404);
    };

    const result = await service.syncAccount(account, { fetchImpl: impl });

    expect(result).toMatchObject({ ok: true, newInbound: 0 });
    expect(result.followersCount).toBeUndefined();
    expect(repo.socialMetricsRepository.list()).toEqual([]);
  });

  it('defaults its clock instead of demanding one', () => {
    // `dueAccounts` takes a `now` with a default; omitting it must still mean "as of right now".
    const never = blueskyAccount({ lastSyncAt: undefined });
    expect(service.dueAccounts([never])).toEqual([never]);
    expect(service.SOCIAL_SYNC_INTERVAL_MS).toBe(15 * 60_000);
  });
});
