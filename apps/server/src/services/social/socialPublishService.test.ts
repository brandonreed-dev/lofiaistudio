import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SocialAccount, SocialPost } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import type { SocialFetch } from './blueskyClient.js';

/**
 * The publisher.
 *
 * A real store and an injected network, because the three claims that matter are all about state:
 * **one row per target**, **`partial` when the networks disagree**, and **a post is claimed before
 * it is sent** so a second trigger cannot double-post.
 */
let service: typeof import('./socialPublishService.js');
let accounts: typeof import('./socialAccountService.js');
let repo: typeof import('../repositories/index.js');
let cloudKeys: typeof import('../cloudKeys.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-social-publish-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  service = await import('./socialPublishService.js');
  accounts = await import('./socialAccountService.js');
  repo = await import('../repositories/index.js');
  cloudKeys = await import('../cloudKeys.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repo.socialAccountRepository.replace([]);
  repo.socialPostRepository.replace([]);
  repo.socialInboundRepository.replace([]);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** A fetch double that answers Bluesky and Reddit, and records what was asked. */
function network(options: { redditRefusal?: boolean } = {}) {
  const calls: string[] = [];
  const impl: SocialFetch = async (url) => {
    calls.push(url);
    if (url.includes('com.atproto.server.createSession')) {
      return json({ accessJwt: 'jwt', refreshJwt: 'r', did: 'did:plc:abc', handle: 'lofi.bsky.social' });
    }
    if (url.includes('com.atproto.repo.createRecord')) {
      return json({ uri: 'at://did:plc:abc/app.bsky.feed.post/3k', cid: 'cid' });
    }
    if (url.includes('access_token')) return json({ access_token: 'reddit-token', expires_in: 3600 });
    if (url.includes('/api/submit')) {
      return options.redditRefusal
        ? json({ json: { errors: [['SUBREDDIT_NOTALLOWED', 'that subreddit does not allow you to post']] } })
        : json({ json: { errors: [], data: { url: 'https://reddit.com/r/x/1', name: 't3_1' } } });
    }
    return json({}, 404);
  };
  return { impl, calls };
}

/** A stored Bluesky account, secrets encrypted exactly as the service writes them. */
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

/** A stored Reddit account, with the app id in the clear and everything else encrypted. */
function redditAccount(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'rdt',
    platform: 'reddit',
    name: 'Docs',
    handle: 'u/lofi',
    enabled: true,
    status: 'connected',
    externalId: 'lofi',
    clientId: 'client-id',
    target: 'r/lofiaistudio',
    accessToken: cloudKeys.encrypt('stale-token'),
    refreshToken: cloudKeys.encrypt('refresh'),
    appSecret: cloudKeys.encrypt('client-secret'),
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A stored post, in whatever state a test needs. */
function post(overrides: Partial<SocialPost> = {}): SocialPost {
  return {
    id: 'post-1',
    name: 'Release notes',
    body: 'v0.2 is out.',
    targetAccountIds: ['bsky'],
    status: 'draft',
    results: [],
    origin: 'composer',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('duePosts', () => {
  const now = new Date('2026-10-29T12:00:00.000Z');

  it('takes scheduled posts whose instant has arrived, soonest first', () => {
    const due = service.duePosts(
      [
        post({ id: 'later', status: 'scheduled', scheduledAt: '2026-10-29T12:30:00.000Z' }),
        post({ id: 'second', status: 'scheduled', scheduledAt: '2026-10-29T11:30:00.000Z' }),
        post({ id: 'first', status: 'scheduled', scheduledAt: '2026-10-29T11:00:00.000Z' }),
      ],
      now,
    );

    expect(due.map((entry) => entry.id)).toEqual(['first', 'second']);
  });

  it('ignores a draft, a published post and a post still in flight', () => {
    const due = service.duePosts(
      [
        post({ id: 'draft', status: 'draft', scheduledAt: '2026-10-29T11:00:00.000Z' }),
        post({ id: 'done', status: 'published', scheduledAt: '2026-10-29T11:00:00.000Z' }),
        post({ id: 'busy', status: 'publishing', scheduledAt: '2026-10-29T11:00:00.000Z' }),
      ],
      now,
    );

    expect(due).toEqual([]);
  });

  it('fails closed on a timestamp it cannot parse', () => {
    // `NaN <= now` is false, so a malformed row must not publish on every tick.
    expect(service.duePosts([post({ status: 'scheduled', scheduledAt: 'not-a-date' })], now)).toEqual([]);
  });
});

describe('publishPost', () => {
  it('publishes to every target and records one success per account', async () => {
    repo.socialAccountRepository.replace([blueskyAccount(), redditAccount()]);
    repo.socialPostRepository.add(post({ targetAccountIds: ['bsky', 'rdt'] }));
    const { impl, calls } = network();

    const published = await service.publishPost(post({ targetAccountIds: ['bsky', 'rdt'] }), { fetchImpl: impl });

    expect(published.status).toBe('published');
    expect(published.results).toHaveLength(2);
    expect(published.results.find((result) => result.accountId === 'bsky')?.externalUrl).toBe(
      'https://bsky.app/profile/lofi.bsky.social/post/3k',
    );
    expect(published.results.find((result) => result.accountId === 'rdt')?.externalUrl).toBe(
      'https://reddit.com/r/x/1',
    );
    expect(published.publishedAt).toBeTruthy();
    // Reddit's token is refreshed before the submit, because the stored one is an hour old at best.
    expect(calls.some((url) => url.includes('access_token'))).toBe(true);
  });

  it('records `partial` when one network refuses and the other does not', async () => {
    repo.socialAccountRepository.replace([blueskyAccount(), redditAccount()]);
    repo.socialPostRepository.add(post({ targetAccountIds: ['bsky', 'rdt'] }));
    const { impl } = network({ redditRefusal: true });

    const published = await service.publishPost(post({ targetAccountIds: ['bsky', 'rdt'] }), { fetchImpl: impl });

    // The whole point of per-target results: one network succeeded and one did not, and neither
    // verdict is allowed to describe the other.
    expect(published.status).toBe('partial');
    expect(published.results.map((result) => result.status)).toEqual(['published', 'failed']);
    expect(published.results[1]?.error).toContain('does not allow you to post');
  });

  it('retries only the targets that did not accept the post, so nothing is posted twice', async () => {
    repo.socialAccountRepository.replace([blueskyAccount(), redditAccount()]);
    const partial = post({
      status: 'partial',
      publishedAt: '2026-10-01T00:00:00.000Z',
      targetAccountIds: ['bsky', 'rdt'],
      results: [
        {
          accountId: 'bsky',
          status: 'published',
          externalUrl: 'https://bsky.app/profile/lofi.bsky.social/post/3k',
          externalId: 'at://did:plc:abc/app.bsky.feed.post/3k',
          at: '2026-10-01T00:00:00.000Z',
        },
        { accountId: 'rdt', status: 'failed', at: '2026-10-01T00:00:00.000Z', error: 'refused' },
      ],
    });
    repo.socialPostRepository.add(partial);
    const { impl, calls } = network();

    const retried = await service.publishPost(partial, { fetchImpl: impl });

    // The network that already has the post is not touched at all — a second copy in front of the
    // audience is the failure this rule exists to prevent, and the queue's own button says "Retry".
    expect(calls.some((url) => url.includes('createSession'))).toBe(false);
    expect(calls.some((url) => url.includes('/api/submit'))).toBe(true);
    expect(retried.status).toBe('published');
    // Both outcomes survive, and the original publish time is kept rather than reset to the retry.
    expect(retried.results).toHaveLength(2);
    expect(retried.results[0]).toMatchObject({ accountId: 'bsky', externalUrl: partial.results[0]?.externalUrl });
    expect(retried.publishedAt).toBe('2026-10-01T00:00:00.000Z');
  });

  it('records `failed` and keeps the reason when nothing published', async () => {
    repo.socialAccountRepository.replace([redditAccount()]);
    repo.socialPostRepository.add(post({ targetAccountIds: ['rdt'] }));
    const { impl } = network({ redditRefusal: true });

    const published = await service.publishPost(post({ targetAccountIds: ['rdt'] }), { fetchImpl: impl });

    expect(published.status).toBe('failed');
    expect(published.publishedAt).toBeUndefined();
  });

  it('refuses a second publish of a post that is already out', async () => {
    repo.socialAccountRepository.replace([blueskyAccount()]);
    repo.socialPostRepository.add(post({ status: 'published' }));

    await expect(
      service.publishPost(post({ status: 'published' }), { fetchImpl: network().impl }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('already been published') });
  });

  it('refuses a post already in flight, so two triggers cannot double-post', async () => {
    repo.socialAccountRepository.replace([blueskyAccount()]);
    repo.socialPostRepository.add(post({ status: 'publishing' }));

    await expect(
      service.publishPost(post({ status: 'publishing' }), { fetchImpl: network().impl }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('already being published') });
  });

  it('refuses a post with no target', async () => {
    repo.socialPostRepository.add(post({ targetAccountIds: [] }));

    await expect(service.publishPost(post({ targetAccountIds: [] }))).rejects.toMatchObject({ status: 400 });
  });

  it('fails a paused account rather than publishing from it', async () => {
    repo.socialAccountRepository.replace([blueskyAccount({ enabled: false })]);
    repo.socialPostRepository.add(post());

    const published = await service.publishPost(post(), { fetchImpl: network().impl });

    expect(published.status).toBe('failed');
    expect(published.results[0]?.error).toContain('paused');
  });

  it('fails a target account that has since been removed', async () => {
    repo.socialPostRepository.add(post({ targetAccountIds: ['gone'] }));

    const published = await service.publishPost(post({ targetAccountIds: ['gone'] }), { fetchImpl: network().impl });

    expect(published.results[0]?.error).toContain('no longer exists');
  });

  it('marks the account as needing a sign-in when the credential is refused', async () => {
    repo.socialAccountRepository.replace([redditAccount()]);
    repo.socialPostRepository.add(post({ targetAccountIds: ['rdt'] }));
    const impl: SocialFetch = async (url) =>
      url.includes('access_token') ? json({ error: 'invalid_grant' }, 401) : json({}, 404);

    const published = await service.publishPost(post({ targetAccountIds: ['rdt'] }), { fetchImpl: impl });

    expect(published.status).toBe('failed');
    // The card has to say so too — not only this row's error.
    expect(accounts.getAccount('rdt')?.status).toBe('needs_reauth');
  });
});

describe('answering an inbound item', () => {
  /** A fetch double that answers Bluesky and captures what it was asked to create. */
  function captor() {
    const bodies: Record<string, unknown>[] = [];
    const impl: SocialFetch = async (url, init) => {
      if (url.includes('createSession')) {
        return json({ accessJwt: 'jwt', refreshJwt: 'r', did: 'did:plc:abc', handle: 'lofi.bsky.social' });
      }
      if (url.includes('createRecord')) {
        bodies.push((JSON.parse(String(init?.body ?? '{}')) as { record?: Record<string, unknown> }).record ?? {});
        return json({ uri: 'at://did:plc:abc/app.bsky.feed.post/answer', cid: 'cid-answer' });
      }
      return json({}, 404);
    };
    return { impl, bodies };
  }

  const item = (overrides: Record<string, unknown> = {}) => ({
    id: 'i1',
    accountId: 'bsky',
    platformMessageId: 'at://did:plc:priya/app.bsky.feed.post/reply-1',
    kind: 'reply' as const,
    author: 'Priya',
    body: 'Great release!',
    receivedAt: '2026-10-28T09:00:00.000Z',
    read: false,
    ...overrides,
  });

  it('threads a Bluesky answer under the item, with both ends of the thread', async () => {
    repo.socialAccountRepository.replace([blueskyAccount()]);
    repo.socialInboundRepository.replace([
      item({
        replyTo: {
          root: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k', cid: 'cid-root' },
          parent: { uri: 'at://did:plc:priya/app.bsky.feed.post/reply-1', cid: 'cid-parent' },
        },
      }),
    ]);
    const answer = post({ inReplyToInboundId: 'i1', origin: 'reply', targetAccountIds: ['bsky'] });
    repo.socialPostRepository.add(answer);
    const { impl, bodies } = captor();

    const published = await service.publishPost(answer, { fetchImpl: impl });

    expect(published.status).toBe('published');
    // Both ids *and* hashes: AT Protocol rejects a half-formed reference.
    expect(bodies[0]?.reply).toEqual({
      root: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k', cid: 'cid-root' },
      parent: { uri: 'at://did:plc:priya/app.bsky.feed.post/reply-1', cid: 'cid-parent' },
    });
    // Answering it is recorded, so "awaiting a reply" can fall.
    expect(repo.socialInboundRepository.list()[0]?.repliedAt).toBeTruthy();
  });

  it('answers as a plain post when the item reported no thread', async () => {
    repo.socialAccountRepository.replace([blueskyAccount()]);
    repo.socialInboundRepository.replace([item({ platformMessageId: 'at://mention-1', kind: 'mention' })]);
    const answer = post({ inReplyToInboundId: 'i1', origin: 'reply', targetAccountIds: ['bsky'] });
    repo.socialPostRepository.add(answer);
    const { impl, bodies } = captor();

    await service.publishPost(answer, { fetchImpl: impl });

    // No invented thread: the body's `@handle` still reaches the person, which is what the composer
    // told the user would happen.
    expect(bodies[0]?.reply).toBeUndefined();
  });

  it('leaves the item unanswered when the answer did not go out', async () => {
    repo.socialAccountRepository.replace([redditAccount({ target: 'r/x' })]);
    repo.socialInboundRepository.replace([item({ accountId: 'rdt', platformMessageId: 't1_abc' })]);
    const answer = post({ inReplyToInboundId: 'i1', origin: 'reply', targetAccountIds: ['rdt'] });
    repo.socialPostRepository.add(answer);
    const { impl } = network({ redditRefusal: true });

    const published = await service.publishPost(answer, { fetchImpl: impl });

    expect(published.status).toBe('failed');
    // A failed answer must not mark the conversation as handled.
    expect(repo.socialInboundRepository.list()[0]?.repliedAt).toBeUndefined();
  });
});
