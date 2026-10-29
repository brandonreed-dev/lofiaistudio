import { describe, expect, it } from 'vitest';
import { percentEncode, signOAuth, xAccessToken, xIdentity, xPost, xPostUrl, xRequestToken } from './xClient.js';

/**
 * The X client.
 *
 * **The signature is the test that matters.** OAuth 1.0a fails with a 401 for a wrong secret *and* for
 * a mis-escaped character, so the escape rules and the base string are pinned against the worked
 * example in RFC 5849 §1.2 / X's own documentation rather than against this implementation's output.
 * Everything else here is the two-step flow's shape: what is signed, and what a refusal becomes.
 */

const ORIGIN = 'https://api.x.com';

/** A fetch double that answers one URL pattern and records what it was asked. */
function stubFetch(answer: (url: string, init: RequestInit | undefined) => Response) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return answer(url, init);
  };
  return { impl: impl as unknown as typeof import('../ssrfGuard.js').safeFetch, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function form(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
}

/** The headers of a recorded call, so a test can assert what was signed. */
function headers(call: { init: RequestInit | undefined } | undefined): Record<string, string> {
  return (call?.init?.headers ?? {}) as Record<string, string>;
}

const APP = { consumerKey: 'ck', consumerSecret: 'cs' };
const TOKEN = { token: 'tk', tokenSecret: 'ts' };

describe('percentEncode', () => {
  it('escapes what encodeURIComponent leaves alone and keeps the unreserved set', () => {
    // OAuth requires `!'()*` escaped; `~` is unreserved and must survive.
    expect(percentEncode("!*'()")).toBe('%21%2A%27%28%29');
    expect(percentEncode('a-b_c.d~e')).toBe('a-b_c.d~e');
    expect(percentEncode('a b+c')).toBe('a%20b%2Bc');
  });
});

describe('signOAuth', () => {
  it('reproduces the RFC 5849 §3.4.1 worked example', () => {
    // The published vector: the request in §3.4.1.1 and its signature in §3.4.1.4. Query parameters,
    // a form body and the oauth set all join one sorted parameter set; a mismatch here is the
    // "correct token, 401" failure that costs an afternoon.
    const signature = signOAuth({
      method: 'POST',
      url: 'http://example.com/request?b5=%3D%253D&a3=a&c%40=&a2=r%20b',
      consumerSecret: 'j49sk3j29djd',
      tokenSecret: 'dh893hdasih9',
      oauth: {
        oauth_consumer_key: '9djdj82h48djs9d2',
        oauth_token: 'kkk9d7dh3k39sjv7',
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: '137131201',
        oauth_nonce: '7d8f3e4a',
      },
      params: { c2: '', a3: '2 q' },
    });

    expect(signature).toBe('r6/TJjbCOr97/+UU0NsvSne7s5g=');
  });

  it('sorts the parameters regardless of insertion order', () => {
    const base = {
      method: 'POST' as const,
      url: `${ORIGIN}/oauth/request_token`,
      consumerSecret: 'cs',
      tokenSecret: '',
    };
    const one = signOAuth({ ...base, oauth: { oauth_nonce: 'n', oauth_timestamp: '1' }, params: { b: '2', a: '1' } });
    const other = signOAuth({ ...base, oauth: { oauth_timestamp: '1', oauth_nonce: 'n' }, params: { a: '1', b: '2' } });

    expect(one).toBe(other);
  });

  it('changes when the token secret changes, because it is half the signing key', () => {
    const base = {
      method: 'POST' as const,
      url: `${ORIGIN}/oauth/access_token`,
      consumerSecret: 'cs',
      oauth: { oauth_nonce: 'n', oauth_timestamp: '1' },
    };

    // The single most common OAuth 1.0a bug: signing with only the consumer secret.
    expect(signOAuth({ ...base, tokenSecret: 'a' })).not.toBe(signOAuth({ ...base, tokenSecret: 'b' }));
  });
});

describe('the PIN flow', () => {
  it('asks for a request token with oob, so no callback is ever visited', async () => {
    const { impl, calls } = stubFetch(() =>
      form('oauth_token=req-token&oauth_token_secret=req-secret&oauth_callback_confirmed=true'),
    );

    const request = await xRequestToken({ fetchImpl: impl, timestamp: 1700000000, nonce: 'n1' }, APP);

    expect(calls[0]?.url).toBe(`${ORIGIN}/oauth/request_token`);
    expect(calls[0]?.init?.method).toBe('POST');
    // The whole reason this flow exists: `oob` is what makes X show a PIN instead of redirecting.
    expect(String(headers(calls[0])['Authorization'])).toContain('oauth_callback="oob"');
    expect(request).toMatchObject({ token: 'req-token', tokenSecret: 'req-secret' });
    expect(request.authorizeUrl).toBe(`${ORIGIN}/oauth/authorize?oauth_token=req-token`);
  });

  it('refuses a request token it cannot use, rather than half-configuring an account', async () => {
    const { impl } = stubFetch(() => form('oauth_token=only-the-token'));

    await expect(xRequestToken({ fetchImpl: impl }, APP)).rejects.toThrow(/did not return a request token/);
  });

  it('exchanges the PIN for the permanent pair, signing with the request token secret', async () => {
    const { impl, calls } = stubFetch(() =>
      form('oauth_token=access-token&oauth_token_secret=access-secret&user_id=42&screen_name=lofi'),
    );

    const tokens = await xAccessToken(
      { fetchImpl: impl, timestamp: 1700000000, nonce: 'n2' },
      { app: APP, request: { token: 'req-token', tokenSecret: 'req-secret' }, pin: '123 4567' },
    );

    expect(calls[0]?.url).toBe(`${ORIGIN}/oauth/access_token`);
    const header = String(headers(calls[0])['Authorization']);
    expect(header).toContain('oauth_verifier="1234567"');
    expect(header).toContain('oauth_token="req-token"');
    expect(tokens).toMatchObject({ token: 'access-token', tokenSecret: 'access-secret', handle: 'lofi' });
  });

  it('says what to do when X rejects the PIN', async () => {
    const { impl } = stubFetch(() => form('oauth_problem=token_rejected', 401));

    // A wrong PIN is a 401 with no useful body, so the message has to name the PIN rather than the app.
    await expect(
      xAccessToken({ fetchImpl: impl }, { app: APP, request: { token: 'r', tokenSecret: 'rs' }, pin: '0000000' }),
    ).rejects.toMatchObject({ code: 'invalid-credentials' });
  });
});

describe('the identity call', () => {
  it('reads the handle and the audience figure', async () => {
    const { impl, calls } = stubFetch(() =>
      json({ data: { id: '42', name: 'LoFi', username: 'lofi', public_metrics: { followers_count: 1200 } } }),
    );

    const identity = await xIdentity({ fetchImpl: impl }, { app: APP, token: TOKEN });

    expect(identity).toMatchObject({ id: '42', handle: 'lofi', name: 'LoFi', followersCount: 1200 });
    // The query is signed as parameters — the bug the RFC test above exists to catch.
    expect(calls[0]?.url).toContain('/2/users/me?user.fields=public_metrics');
  });

  it('refuses an answer with no account rather than storing a nameless row', async () => {
    const { impl } = stubFetch(() => json({ data: {} }));

    await expect(xIdentity({ fetchImpl: impl }, { app: APP, token: TOKEN })).rejects.toThrow(/returned no account/);
  });
});

describe('posting', () => {
  it('posts the text as JSON and answers a URL a person can open', async () => {
    const { impl, calls } = stubFetch(() => json({ data: { id: '1750000000000000000', text: 'hi' } }));

    const post = await xPost({ fetchImpl: impl }, { app: APP, token: TOKEN, text: 'v0.2 is out.' });

    expect(calls[0]?.url).toBe(`${ORIGIN}/2/tweets`);
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ text: 'v0.2 is out.' });
    expect(post.url).toBe('https://x.com/i/web/status/1750000000000000000');
  });

  it('maps a duplicate-post 403 to `refused` rather than a bad credential', async () => {
    const { impl } = stubFetch(() =>
      json({ detail: 'You are not allowed to create a Tweet with duplicate content.' }, 403),
    );

    // 403 is not "check your password": X returns it for content rules and for an app without the
    // write permission, and sending the user to re-authorise would be a wild goose chase.
    await expect(xPost({ fetchImpl: impl }, { app: APP, token: TOKEN, text: 'same' })).rejects.toMatchObject({
      code: 'refused',
      message: 'You are not allowed to create a Tweet with duplicate content.',
    });
  });

  it('reports a rate limit as one, so the row can say "wait"', async () => {
    const { impl } = stubFetch(() => json({ detail: 'Too Many Requests' }, 429));

    await expect(xPost({ fetchImpl: impl }, { app: APP, token: TOKEN, text: 'x' })).rejects.toMatchObject({
      code: 'rate-limited',
    });
  });

  it('refuses an empty body before spending a request', async () => {
    const { impl, calls } = stubFetch(() => json({}));

    await expect(xPost({ fetchImpl: impl }, { app: APP, token: TOKEN, text: '   ' })).rejects.toThrow(/no text/);
    expect(calls).toHaveLength(0);
  });
});

describe('xPostUrl', () => {
  it('uses X’s canonical permalink form', () => {
    expect(xPostUrl('123')).toBe('https://x.com/i/web/status/123');
  });
});
