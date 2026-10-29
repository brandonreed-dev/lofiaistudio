import { describe, expect, it } from 'vitest';
import {
  blueskyBase,
  blueskyCreateSession,
  blueskyGetEngagement,
  blueskyGetProfile,
  blueskyListInbound,
  blueskyPostUrl,
  blueskyPublishPost,
  type SocialFetch,
} from './blueskyClient.js';
import { SocialApiError } from './errors.js';

/**
 * The Bluesky client, driven through an injected `fetch`.
 *
 * No test touches the network: `fetchImpl` is the module's own seam
 * (`docs/context/testing.md`), so each case asserts the **request** the client builds and
 * how it reads the answer — not that a mock was called.
 */

/** A fetch double that records requests and replays one answer. */
function stubFetch(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl: SocialFetch = async (url, init) => {
    calls.push({ url, ...(init ? { init } : {}) });
    return answer();
  };
  return { impl, calls };
}

/** A JSON answer, without pretending to be a duck-typed `Response`. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const SESSION = {
  accessJwt: 'access-token',
  refreshJwt: 'refresh-token',
  did: 'did:plc:abc',
  handle: 'lofi.bsky.social',
};

describe('blueskyBase', () => {
  it('defaults to bsky.social and strips a trailing slash', () => {
    expect(blueskyBase()).toBe('https://bsky.social');
    expect(blueskyBase('https://pds.example.com/')).toBe('https://pds.example.com');
    expect(blueskyBase('   ')).toBe('https://bsky.social');
  });
});

describe('blueskyCreateSession', () => {
  it('posts the handle and app password, and returns the session', async () => {
    const { impl, calls } = stubFetch(() => json(SESSION));

    const session = await blueskyCreateSession(
      { fetchImpl: impl },
      { handle: '@lofi.bsky.social', appPassword: 'abcd-efgh' },
    );

    expect(calls[0]?.url).toBe('https://bsky.social/xrpc/com.atproto.server.createSession');
    expect(calls[0]?.init?.method).toBe('POST');
    // The leading @ is stripped: atproto takes the bare handle and a handle with one is refused.
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      identifier: 'lofi.bsky.social',
      password: 'abcd-efgh',
    });
    expect(session).toEqual({
      accessJwt: 'access-token',
      refreshJwt: 'refresh-token',
      did: 'did:plc:abc',
      handle: 'lofi.bsky.social',
    });
  });

  it('refuses a blank credential without making a request', async () => {
    const { impl, calls } = stubFetch(() => json(SESSION));

    await expect(blueskyCreateSession({ fetchImpl: impl }, { handle: '', appPassword: 'x' })).rejects.toThrow(
      SocialApiError,
    );
    await expect(blueskyCreateSession({ fetchImpl: impl }, { handle: 'a', appPassword: '  ' })).rejects.toThrow(
      /app password/,
    );
    expect(calls).toHaveLength(0);
  });

  it('refuses an answer that carries no session', async () => {
    const { impl } = stubFetch(() => json({ did: 'did:plc:abc' }));

    await expect(blueskyCreateSession({ fetchImpl: impl }, { handle: 'a', appPassword: 'b' })).rejects.toThrow(
      /without returning a session/,
    );
  });

  it('maps a refusal onto the code the panel needs', async () => {
    const unauthorized = stubFetch(() => json({ message: 'Invalid identifier or password' }, 401));
    const refused = await blueskyCreateSession(
      { fetchImpl: unauthorized.impl },
      { handle: 'a', appPassword: 'b' },
    ).catch((error: SocialApiError) => error);

    expect(refused).toBeInstanceOf(SocialApiError);
    expect((refused as SocialApiError).code).toBe('invalid-credentials');
    // The platform's own words are kept rather than replaced by a generic sentence.
    expect((refused as SocialApiError).message).toBe('Invalid identifier or password');

    const limited = stubFetch(() => json({}, 429));
    await expect(
      blueskyCreateSession({ fetchImpl: limited.impl }, { handle: 'a', appPassword: 'b' }),
    ).rejects.toMatchObject({ code: 'rate-limited' });

    const broken = stubFetch(() => json({ message: 'Something else' }, 502));
    await expect(
      blueskyCreateSession({ fetchImpl: broken.impl }, { handle: 'a', appPassword: 'b' }),
    ).rejects.toMatchObject({ code: 'refused', status: 502 });
  });

  it('separates an unreachable host from a timeout', async () => {
    const down = stubFetch(() => {
      throw new Error('ECONNREFUSED');
    });
    await expect(
      blueskyCreateSession(
        { fetchImpl: down.impl },
        { handle: 'a', appPassword: 'b', pdsUrl: 'https://pds.example.com' },
      ),
    ).rejects.toMatchObject({ code: 'unreachable' });
    // The instance address is honoured, which is what makes a self-hosted PDS possible.
    expect(down.calls[0]?.url).toBe('https://pds.example.com/xrpc/com.atproto.server.createSession');

    const slow = stubFetch(() => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    await expect(
      blueskyCreateSession({ fetchImpl: slow.impl }, { handle: 'a', appPassword: 'b' }),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('treats an empty or non-JSON body as an empty answer rather than throwing', async () => {
    const empty = stubFetch(() => new Response('', { status: 500 }));
    await expect(
      blueskyCreateSession({ fetchImpl: empty.impl }, { handle: 'a', appPassword: 'b' }),
    ).rejects.toMatchObject({ code: 'refused' });

    const html = stubFetch(() => new Response('<html>nope</html>', { status: 500 }));
    await expect(
      blueskyCreateSession({ fetchImpl: html.impl }, { handle: 'a', appPassword: 'b' }),
    ).rejects.toMatchObject({ code: 'refused' });
  });
});

describe('blueskyGetProfile', () => {
  it('reads the counts the platform reports and leaves the rest absent', async () => {
    const { impl, calls } = stubFetch(() =>
      json({ did: 'did:plc:abc', handle: 'lofi.bsky.social', followersCount: 1240 }),
    );

    const profile = await blueskyGetProfile({ fetchImpl: impl }, { actor: 'did:plc:abc', accessJwt: 'token' });

    expect(calls[0]?.url).toContain('/xrpc/app.bsky.actor.getProfile?actor=did%3Aplc%3Aabc');
    expect(calls[0]?.init?.headers).toMatchObject({ Authorization: 'Bearer token' });
    expect(profile.followersCount).toBe(1240);
    // `followsCount`/`postsCount` were not in the answer, so the keys must not exist at all.
    expect('followsCount' in profile).toBe(false);
    expect('postsCount' in profile).toBe(false);
  });

  it('keeps a reported zero as a zero', async () => {
    const { impl } = stubFetch(() => json({ did: 'did:plc:abc', handle: 'x', followersCount: 0 }));

    // A platform that says "0 followers" is reporting a measurement; `—` means "not reported".
    expect((await blueskyGetProfile({ fetchImpl: impl }, { actor: 'x' })).followersCount).toBe(0);
  });
});

describe('blueskyPublishPost', () => {
  it('creates the record with an explicit timestamp and returns its uri', async () => {
    const { impl, calls } = stubFetch(() => json({ uri: 'at://did:plc:abc/app.bsky.feed.post/1', cid: 'cid-1' }));

    const result = await blueskyPublishPost(
      { fetchImpl: impl },
      { did: 'did:plc:abc', accessJwt: 'token', text: 'hello', createdAt: '2026-10-29T10:00:00.000Z' },
    );

    expect(calls[0]?.url).toContain('/xrpc/com.atproto.repo.createRecord');
    const body = JSON.parse(String(calls[0]?.init?.body)) as {
      repo: string;
      collection: string;
      record: Record<string, unknown>;
    };
    expect(body.repo).toBe('did:plc:abc');
    expect(body.collection).toBe('app.bsky.feed.post');
    expect(body.record).toEqual({
      $type: 'app.bsky.feed.post',
      text: 'hello',
      createdAt: '2026-10-29T10:00:00.000Z',
    });
    expect(result.uri).toBe('at://did:plc:abc/app.bsky.feed.post/1');
  });

  it('attaches the reply refs, defaulting the root to the parent', async () => {
    const { impl, calls } = stubFetch(() => json({ uri: 'at://new', cid: 'cid-2' }));

    await blueskyPublishPost(
      { fetchImpl: impl },
      { did: 'did:plc:abc', accessJwt: 't', text: 'reply', replyTo: { uri: 'at://parent', cid: 'p-cid' } },
    );

    const record = (JSON.parse(String(calls[0]?.init?.body)) as { record: { reply: Record<string, unknown> } }).record;
    expect(record.reply).toEqual({
      root: { uri: 'at://parent', cid: 'p-cid' },
      parent: { uri: 'at://parent', cid: 'p-cid' },
    });
  });

  it('refuses a 200 that carries no record id', async () => {
    const { impl } = stubFetch(() => json({ cid: 'cid' }));

    await expect(blueskyPublishPost({ fetchImpl: impl }, { did: 'd', accessJwt: 't', text: 'x' })).rejects.toThrow(
      /no record id/,
    );
  });
});

describe('blueskyPostUrl', () => {
  it('builds the public post URL from the record key', () => {
    expect(blueskyPostUrl('lofi.bsky.social', 'at://did:plc:abc/app.bsky.feed.post/3k2')).toBe(
      'https://bsky.app/profile/lofi.bsky.social/post/3k2',
    );
  });
});

describe('blueskyListInbound', () => {
  it('keeps conversational notifications and drops engagement', async () => {
    const { impl, calls } = stubFetch(() =>
      json({
        notifications: [
          {
            uri: 'at://did:plc:abc/app.bsky.feed.post/reply-1',
            reason: 'reply',
            indexedAt: '2026-10-29T09:00:00.000Z',
            author: { handle: 'priya.bsky.social', displayName: 'Priya' },
            record: { text: 'Great release!' },
          },
          // A like is engagement, not something a person reads or answers.
          { uri: 'at://like-1', reason: 'like', author: { handle: 'x' }, record: {} },
          // A reply with no text has nothing to show or answer.
          { uri: 'at://empty', reason: 'reply', author: { handle: 'y' }, record: {} },
          {
            uri: 'at://mention-1',
            reason: 'mention',
            author: { handle: 'zed.bsky.social' },
            record: { text: '@you hi' },
          },
        ],
      }),
    );

    const inbound = await blueskyListInbound({ fetchImpl: impl }, { accessJwt: 'token', limit: 10 });

    expect(calls[0]?.url).toContain('limit=10');
    expect(inbound).toHaveLength(2);
    expect(inbound[0]).toMatchObject({
      id: 'at://did:plc:abc/app.bsky.feed.post/reply-1',
      author: 'Priya',
      authorHandle: 'priya.bsky.social',
      text: 'Great release!',
      url: 'https://bsky.app/profile/priya.bsky.social/post/reply-1',
    });
    // A notification with no display name falls back to the handle rather than `undefined`.
    expect(inbound[1]?.author).toBe('zed.bsky.social');
  });

  it('answers an empty list for an answer with no notifications array', async () => {
    const { impl } = stubFetch(() => json({}));

    expect(await blueskyListInbound({ fetchImpl: impl }, { accessJwt: 't' })).toEqual([]);
  });

  it('carries the thread refs, so an answer can be posted as a real reply', async () => {
    const { impl } = stubFetch(() =>
      json({
        notifications: [
          {
            uri: 'at://did:plc:priya/app.bsky.feed.post/reply-1',
            reason: 'reply',
            indexedAt: '2026-10-29T09:00:00.000Z',
            author: { handle: 'priya.bsky.social' },
            record: {
              text: 'Great release!',
              reply: {
                root: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k', cid: 'cid-root' },
                parent: { uri: 'at://did:plc:priya/app.bsky.feed.post/reply-1', cid: 'cid-parent' },
              },
            },
          },
        ],
      }),
    );

    const [item] = await blueskyListInbound({ fetchImpl: impl }, { accessJwt: 't' });

    // Both ends, both halves: the publisher needs all four strings and nothing else.
    expect(item?.replyTo).toEqual({
      root: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k', cid: 'cid-root' },
      parent: { uri: 'at://did:plc:priya/app.bsky.feed.post/reply-1', cid: 'cid-parent' },
    });
  });

  it('drops a half-reported thread rather than storing a reference the PDS would reject', async () => {
    const { impl } = stubFetch(() =>
      json({
        notifications: [
          {
            uri: 'at://reply-1',
            reason: 'reply',
            author: { handle: 'priya.bsky.social' },
            record: {
              text: 'hi',
              // A parent with no cid: there is no way to build a valid reply from this.
              reply: { root: { uri: 'at://root', cid: 'cid-root' }, parent: { uri: 'at://reply-1' } },
            },
          },
          {
            uri: 'at://reply-2',
            reason: 'reply',
            author: { handle: 'zed.bsky.social' },
            record: { text: 'hi', reply: { root: { uri: 'at://root' }, parent: { uri: 'at://reply-2', cid: 'c' } } },
          },
        ],
      }),
    );

    const inbound = await blueskyListInbound({ fetchImpl: impl }, { accessJwt: 't' });

    expect(inbound).toHaveLength(2);
    expect(inbound[0]?.replyTo).toBeUndefined();
    expect(inbound[1]?.replyTo).toBeUndefined();
  });
});

describe('blueskyGetEngagement', () => {
  it('maps the three counts, defaulting an omitted one to zero', async () => {
    const { impl, calls } = stubFetch(() =>
      json({
        posts: [
          { uri: 'at://a', likeCount: 5, replyCount: 2, repostCount: 1 },
          { uri: 'at://b', likeCount: 3 },
        ],
      }),
    );

    const result = await blueskyGetEngagement({ fetchImpl: impl }, { uris: ['at://a', 'at://b'] });

    expect(result.get('at://a')).toEqual({ likes: 5, replies: 2, reposts: 1 });
    // No engagement really is an empty count, unlike an unreported *audience*.
    expect(result.get('at://b')).toEqual({ likes: 3, replies: 0, reposts: 0 });
    // Both uris travel as repeated query parameters.
    expect(calls[0]?.url).toContain('uris=at%3A%2F%2Fa');
  });

  it('makes no request when there is nothing to ask about', async () => {
    const { impl, calls } = stubFetch(() => json({ posts: [] }));

    expect((await blueskyGetEngagement({ fetchImpl: impl }, { uris: [] })).size).toBe(0);
    expect(calls).toHaveLength(0);
  });
});
