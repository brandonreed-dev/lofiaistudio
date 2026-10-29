import { safeFetch } from '../ssrfGuard.js';
import { refusalFromStatus, readJsonObject, SocialApiError } from './errors.js';

/**
 * The Reddit client.
 *
 * **Why a "script" app.** Reddit is the second platform this build can reach from loopback,
 * and the reason is its app *type*: a script app authenticates with a client id/secret plus the
 * account's own credentials and needs **no redirect URI**. An "installed app" or "web app"
 * would need one, which a loopback-only build cannot provide.
 *
 * **The password is used once.** It buys a bearer token and is never stored; only the token
 * (and the refresh token Reddit returns for a script app) is kept, encrypted. That is the
 * difference between this client and the Bluesky one, where the app password *is* the
 * long-lived credential.
 *
 * **Two quirks that look like bugs and are not:**
 *  - The token endpoint is `www.reddit.com` with **HTTP Basic** auth; the API is
 *    `oauth.reddit.com` with a bearer. Mixing them up returns 401 from a working credential.
 *  - Reddit rejects a generic `User-Agent`. The one sent here names this app and is required on
 *    every request, not just the token call.
 */

const TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
const API_BASE = 'https://oauth.reddit.com';

/** Reddit asks for a descriptive UA; a library default is throttled or refused. */
const USER_AGENT = 'lofiaistudio/0.2 (local socials panel)';

const REQUEST_TIMEOUT_MS = 20_000;

export interface RedditDeps {
  /** Injected in tests; `safeFetch` in production. */
  fetchImpl?: typeof safeFetch;
  /** The API origin, overridable so a test can assert the exact URL. */
  apiBase?: string;
}

export interface RedditSession {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

export interface RedditSubmission {
  id: string;
  url: string;
}

/** One inbox item: a comment (`t1`) or a private message (`t4`). */
export interface RedditInbound {
  /** The fullname (`t1_abc`), which is the dedupe key. */
  id: string;
  kind: 'comment' | 'dm';
  author: string;
  body: string;
  receivedAt: string;
  url?: string;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Call the API and decode the answer.
 *
 * A non-2xx becomes a `SocialApiError` through the shared mapping, so a refusal reads the same
 * way it does for Bluesky.
 */
async function call(
  deps: RedditDeps,
  url: string,
  init: RequestInit,
  headers: Record<string, string>,
): Promise<Record<string, unknown>> {
  const transport = deps.fetchImpl ?? safeFetch;

  let response: Response;
  try {
    response = await transport(url, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, ...headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'TimeoutError';
    throw new SocialApiError(
      aborted ? 'Reddit did not answer in time.' : `Reddit could not be reached: ${message(error)}`,
      aborted ? 'timeout' : 'unreachable',
    );
  }

  const payload = await readJsonObject(response);
  if (response.ok) return payload;

  // Reddit's error bodies are inconsistent: a token refusal is `{ error: 'invalid_grant' }`
  // while the API answers `{ message, error }`.
  const platformError =
    typeof payload.error === 'string'
      ? payload.error
      : typeof payload.message === 'string'
        ? payload.message
        : undefined;
  throw refusalFromStatus(response.status, platformError, 'Reddit');
}

/** Sign in with a script app's client id/secret and the account it acts as. */
export async function redditCreateSession(
  deps: RedditDeps,
  credentials: { clientId: string; clientSecret: string; username: string; password: string },
): Promise<RedditSession> {
  const clientId = credentials.clientId.trim();
  const clientSecret = credentials.clientSecret.trim();
  const username = credentials.username.trim();

  if (!clientId || !clientSecret) {
    throw new SocialApiError('A client id and secret are both required.', 'invalid-credentials');
  }
  if (!username || !credentials.password) {
    throw new SocialApiError('A username and password are both required.', 'invalid-credentials');
  }

  // HTTP Basic, per RFC 6749 §2.3.1 — the one place this client differs from every other call.
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const body = new URLSearchParams({ grant_type: 'password', username, password: credentials.password });

  const payload = await call(
    deps,
    TOKEN_URL,
    { method: 'POST', body: body.toString() },
    { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  );

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
  if (!accessToken) throw new SocialApiError('Reddit signed in without returning a token.', 'refused');

  return {
    accessToken,
    ...(typeof payload.refresh_token === 'string' ? { refreshToken: payload.refresh_token } : {}),
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : 3600,
  };
}

/** The account a token belongs to — what "Test connection" reports. */
export async function redditIdentity(deps: RedditDeps, accessToken: string): Promise<{ name: string }> {
  const payload = await call(
    deps,
    `${deps.apiBase ?? API_BASE}/api/v1/me`,
    { method: 'GET' },
    { Authorization: `Bearer ${accessToken}` },
  );
  const name = typeof payload.name === 'string' ? payload.name : '';
  if (!name) throw new SocialApiError('Reddit accepted the token but returned no account.', 'refused');
  return { name };
}

/**
 * Submit a self-post.
 *
 * `api_type: 'json'` makes Reddit answer with a structured body instead of an HTML redirect,
 * and an `errors` array that is **non-empty on a soft refusal** — a 200 that did not post.
 * That case is thrown rather than recorded as success, because the post does not exist.
 */
export async function redditSubmit(
  deps: RedditDeps,
  request: { accessToken: string; subreddit: string; title: string; text: string },
): Promise<RedditSubmission> {
  const subreddit = normaliseSubreddit(request.subreddit);
  if (!subreddit) throw new SocialApiError('This account needs a subreddit before it can post.', 'refused');
  if (!request.title.trim()) throw new SocialApiError('A Reddit post needs a title.', 'refused');

  const body = new URLSearchParams({
    api_type: 'json',
    kind: 'self',
    sr: subreddit,
    title: request.title.trim(),
    text: request.text,
  });

  const payload = await call(
    deps,
    `${deps.apiBase ?? API_BASE}/api/submit`,
    { method: 'POST', body: body.toString() },
    { Authorization: `Bearer ${request.accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  );

  const json = (payload.json ?? {}) as Record<string, unknown>;
  const errors = Array.isArray(json.errors) ? json.errors : [];
  if (errors.length > 0) {
    // `[['SUBREDDIT_NOTALLOWED', 'that subreddit does not allow you to post', 'sr']]`
    const first = errors[0];
    const reason = Array.isArray(first) ? String(first[1] ?? first[0] ?? '') : String(first);
    throw new SocialApiError(reason || 'Reddit refused the submission.', 'refused');
  }

  const data = (json.data ?? {}) as Record<string, unknown>;
  const url = typeof data.url === 'string' ? data.url : '';
  const id = typeof data.name === 'string' ? data.name : typeof data.id === 'string' ? data.id : '';
  if (!url) throw new SocialApiError('Reddit accepted the post but returned no URL.', 'refused');
  return { id, url };
}

/** `r/lofi`, `/r/lofi`, `lofi` and `u/name` all normalise to the bare name Reddit expects. */
export function normaliseSubreddit(value: string): string {
  return value
    .trim()
    .replace(/^\/?(?:r|u)\//i, '')
    .trim();
}

/**
 * The account's inbox: replies to our posts and direct messages.
 *
 * `/message/inbox` returns both kinds in one list (`t1` = a comment, `t4` = a private message), which
 * is why the projection reads `kind` from the fullname's prefix rather than from a query parameter.
 * Only items addressed to this account appear, and a script app's `*` scope is what makes the endpoint
 * reachable at all.
 */
export async function redditInbox(
  deps: RedditDeps,
  request: { accessToken: string; limit?: number },
): Promise<RedditInbound[]> {
  const query = new URLSearchParams({ limit: String(request.limit ?? 25), mark: 'false' });
  const payload = await call(
    deps,
    `${deps.apiBase ?? API_BASE}/message/inbox?${query.toString()}`,
    { method: 'GET' },
    { Authorization: `Bearer ${request.accessToken}` },
  );

  const listing = (payload.data ?? {}) as Record<string, unknown>;
  const children = Array.isArray(listing.children) ? listing.children : [];
  return children.flatMap((child) => toInbound(child));
}

/** One item from a listing row, or nothing when it carries no body. */
function toInbound(child: unknown): RedditInbound[] {
  if (!child || typeof child !== 'object') return [];
  const row = ((child as Record<string, unknown>).data ?? {}) as Record<string, unknown>;
  const fullname = typeof row.name === 'string' ? row.name : '';
  const body = typeof row.body === 'string' ? row.body : '';
  if (!fullname || !body) return [];

  // `t1_…` is a comment, `t4_…` is a private message — the id is the only discriminator the API gives.
  const kind = fullname.startsWith('t4') ? 'dm' : 'comment';
  const author = typeof row.author === 'string' ? row.author : 'unknown';
  const created = typeof row.created_utc === 'number' ? row.created_utc * 1000 : Date.now();
  const permalink = typeof row.permalink === 'string' ? row.permalink : '';

  return [
    {
      id: fullname,
      kind,
      author,
      body,
      receivedAt: new Date(created).toISOString(),
      ...(permalink ? { url: `https://www.reddit.com${permalink}` } : {}),
    },
  ];
}

/**
 * Renew a script app's token.
 *
 * Reddit's access token lasts **an hour**, so a post scheduled overnight cannot be published
 * with the one captured at connect time. The refresh call needs the same client credentials as
 * the sign-in — which is why the account keeps the app id in the clear and the secret encrypted.
 *
 * Called before every publish rather than on an expiry timer: one extra request is cheaper than
 * a clock nobody can verify, and it makes "the token quietly expired" impossible.
 */
export async function redditRefreshSession(
  deps: RedditDeps,
  credentials: { clientId: string; clientSecret: string; refreshToken: string },
): Promise<RedditSession> {
  if (!credentials.clientId || !credentials.clientSecret || !credentials.refreshToken) {
    throw new SocialApiError('This account needs reconnecting before it can publish.', 'unauthorized');
  }

  const basic = Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64');
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: credentials.refreshToken });

  const payload = await call(
    deps,
    TOKEN_URL,
    { method: 'POST', body: body.toString() },
    { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
  );

  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : '';
  if (!accessToken) {
    // A rejected refresh is `invalid_grant`: the connection is dead and only a human can fix it.
    throw new SocialApiError('The saved Reddit sign-in is no longer valid. Reconnect the account.', 'unauthorized');
  }
  return {
    accessToken,
    refreshToken: credentials.refreshToken,
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : 3600,
  };
}
