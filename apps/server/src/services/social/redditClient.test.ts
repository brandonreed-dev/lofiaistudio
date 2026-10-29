import { describe, expect, it } from 'vitest';
import type { SocialFetch } from './blueskyClient.js';
import {
  normaliseSubreddit,
  redditCreateSession,
  redditIdentity,
  redditRefreshSession,
  redditSubmit,
} from './redditClient.js';
import { SocialApiError } from './errors.js';

/**
 * The Reddit client, driven through an injected `fetch`.
 *
 * The properties worth pinning are the ones that are easy to get subtly wrong and impossible to
 * notice: **Basic** auth on the token endpoint and **Bearer** on the API, the `User-Agent` Reddit
 * requires on every request, and the soft refusal — a 200 whose `json.errors` is non-empty and
 * which therefore did *not* post.
 */

function stubFetch(answer: () => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl: SocialFetch = async (url, init) => {
    calls.push({ url, ...(init ? { init } : {}) });
    return answer();
  };
  return { impl, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const CREDENTIALS = { clientId: 'client-id', clientSecret: 'client-secret', username: 'lofi', password: 'pw' };

describe('normaliseSubreddit', () => {
  it('accepts every shape a person types and returns the bare name', () => {
    expect(normaliseSubreddit('r/lofiaistudio')).toBe('lofiaistudio');
    expect(normaliseSubreddit('/r/lofiaistudio')).toBe('lofiaistudio');
    expect(normaliseSubreddit('lofiaistudio')).toBe('lofiaistudio');
    // A profile "subreddit" is `u/name`, and Reddit wants the bare name for that too.
    expect(normaliseSubreddit('u/brandon')).toBe('brandon');
    expect(normaliseSubreddit('   ')).toBe('');
  });
});

describe('redditCreateSession', () => {
  it('posts a password grant with Basic auth and the required User-Agent', async () => {
    const { impl, calls } = stubFetch(() =>
      json({ access_token: 'token', refresh_token: 'refresh', expires_in: 3600 }),
    );

    const session = await redditCreateSession({ fetchImpl: impl }, CREDENTIALS);

    expect(calls[0]?.url).toBe('https://www.reddit.com/api/v1/access_token');
    const headers = calls[0]?.init?.headers as Record<string, string>;
    // The token endpoint is the one call that uses Basic, not Bearer.
    expect(headers.Authorization).toBe(`Basic ${Buffer.from('client-id:client-secret').toString('base64')}`);
    expect(headers['User-Agent']).toContain('lofiaistudio');
    expect(String(calls[0]?.init?.body)).toBe('grant_type=password&username=lofi&password=pw');
    expect(session).toEqual({ accessToken: 'token', refreshToken: 'refresh', expiresIn: 3600 });
  });

  it('refuses an incomplete credential without making a request', async () => {
    const { impl, calls } = stubFetch(() => json({ access_token: 't' }));

    await expect(redditCreateSession({ fetchImpl: impl }, { ...CREDENTIALS, clientId: '' })).rejects.toThrow(
      /client id/,
    );
    await expect(redditCreateSession({ fetchImpl: impl }, { ...CREDENTIALS, password: '' })).rejects.toThrow(
      /username and password/,
    );
    expect(calls).toHaveLength(0);
  });

  it('refuses an answer with no token', async () => {
    const { impl } = stubFetch(() => json({}));

    await expect(redditCreateSession({ fetchImpl: impl }, CREDENTIALS)).rejects.toThrow(/without returning a token/);
  });

  it('maps a refusal onto the code the panel needs', async () => {
    const unauthorized = stubFetch(() => json({ error: 'invalid_grant' }, 401));
    await expect(redditCreateSession({ fetchImpl: unauthorized.impl }, CREDENTIALS)).rejects.toMatchObject({
      code: 'invalid-credentials',
    });

    const limited = stubFetch(() => json({}, 429));
    await expect(redditCreateSession({ fetchImpl: limited.impl }, CREDENTIALS)).rejects.toMatchObject({
      code: 'rate-limited',
    });

    const refused = stubFetch(() => json({ message: 'Forbidden' }, 403));
    const failure = await redditCreateSession({ fetchImpl: refused.impl }, CREDENTIALS).catch(
      (error: SocialApiError) => error,
    );
    // 403 is *not* folded into invalid-credentials: Reddit returns it for a community that
    // refuses submissions, and sending the user to re-paste a working password would mislead.
    expect((failure as SocialApiError).code).toBe('refused');
    expect((failure as SocialApiError).message).toBe('Forbidden');
  });

  it('separates unreachable from timeout', async () => {
    const down = stubFetch(() => {
      throw new Error('ECONNREFUSED');
    });
    await expect(redditCreateSession({ fetchImpl: down.impl }, CREDENTIALS)).rejects.toMatchObject({
      code: 'unreachable',
    });

    const slow = stubFetch(() => {
      throw new DOMException('timed out', 'TimeoutError');
    });
    await expect(redditCreateSession({ fetchImpl: slow.impl }, CREDENTIALS)).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('redditRefreshSession', () => {
  it('renews with the same client credential and keeps the refresh token', async () => {
    const { impl, calls } = stubFetch(() => json({ access_token: 'fresh', expires_in: 3600 }));

    const session = await redditRefreshSession(
      { fetchImpl: impl },
      { clientId: 'client-id', clientSecret: 'secret', refreshToken: 'refresh' },
    );

    expect(String(calls[0]?.init?.body)).toBe('grant_type=refresh_token&refresh_token=refresh');
    expect(session).toEqual({ accessToken: 'fresh', refreshToken: 'refresh', expiresIn: 3600 });
  });

  it('reports a dead connection as a credential problem, not a network fault', async () => {
    const { impl } = stubFetch(() => json({ error: 'invalid_grant' }, 401));

    // `invalid-credentials` is what makes the publisher mark the *account* as needing a sign-in.
    await expect(
      redditRefreshSession({ fetchImpl: impl }, { clientId: 'c', clientSecret: 's', refreshToken: 'r' }),
    ).rejects.toMatchObject({ code: 'invalid-credentials' });
  });

  it('refuses a half-stored account without a request', async () => {
    const { impl, calls } = stubFetch(() => json({ access_token: 't' }));

    await expect(
      redditRefreshSession({ fetchImpl: impl }, { clientId: 'c', clientSecret: '', refreshToken: 'r' }),
    ).rejects.toMatchObject({ code: 'unauthorized' });
    expect(calls).toHaveLength(0);
  });
});

describe('redditIdentity', () => {
  it('reads the account name from a Bearer call', async () => {
    const { impl, calls } = stubFetch(() => json({ name: 'lofi' }));

    expect(await redditIdentity({ fetchImpl: impl }, 'token')).toEqual({ name: 'lofi' });
    expect(calls[0]?.url).toBe('https://oauth.reddit.com/api/v1/me');
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('refuses an answer with no account', async () => {
    const { impl } = stubFetch(() => json({}));

    await expect(redditIdentity({ fetchImpl: impl }, 't')).rejects.toThrow(/returned no account/);
  });
});

describe('redditSubmit', () => {
  it('submits a self-post with the title, text and normalised subreddit', async () => {
    const { impl, calls } = stubFetch(() =>
      json({ json: { errors: [], data: { url: 'https://reddit.com/r/x/1', name: 't3_1' } } }),
    );

    const submission = await redditSubmit(
      { fetchImpl: impl },
      { accessToken: 'token', subreddit: 'r/lofiaistudio', title: 'Release notes', text: 'The body' },
    );

    const body = new URLSearchParams(String(calls[0]?.init?.body));
    expect(calls[0]?.url).toBe('https://oauth.reddit.com/api/submit');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(body.get('sr')).toBe('lofiaistudio');
    expect(body.get('title')).toBe('Release notes');
    expect(body.get('text')).toBe('The body');
    // `api_type=json` is what makes Reddit answer with a body instead of an HTML redirect.
    expect(body.get('api_type')).toBe('json');
    expect(body.get('kind')).toBe('self');
    expect(submission).toEqual({ id: 't3_1', url: 'https://reddit.com/r/x/1' });
  });

  it('throws a soft refusal — a 200 whose errors array is non-empty — because nothing posted', async () => {
    const { impl } = stubFetch(() =>
      json({ json: { errors: [['SUBREDDIT_NOTALLOWED', 'that subreddit does not allow you to post', 'sr']] } }),
    );

    await expect(
      redditSubmit({ fetchImpl: impl }, { accessToken: 't', subreddit: 'x', title: 'y', text: '' }),
    ).rejects.toThrow(/does not allow you to post/);
  });

  it('refuses a submission with no destination or no title', async () => {
    const { impl, calls } = stubFetch(() => json({ json: { errors: [] } }));

    await expect(
      redditSubmit({ fetchImpl: impl }, { accessToken: 't', subreddit: '', title: 'x', text: '' }),
    ).rejects.toThrow(/needs a subreddit/);
    await expect(
      redditSubmit({ fetchImpl: impl }, { accessToken: 't', subreddit: 'x', title: '   ', text: '' }),
    ).rejects.toThrow(/needs a title/);
    expect(calls).toHaveLength(0);
  });

  it('refuses a 200 that carries no URL', async () => {
    const { impl } = stubFetch(() => json({ json: { errors: [], data: {} } }));

    await expect(
      redditSubmit({ fetchImpl: impl }, { accessToken: 't', subreddit: 'x', title: 'y', text: '' }),
    ).rejects.toThrow(/returned no URL/);
  });
});
