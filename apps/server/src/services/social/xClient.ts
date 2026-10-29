import { createHmac, randomBytes } from 'crypto';
import { safeFetch } from '../ssrfGuard.js';
import { platformMessage, refusalFromStatus, SocialApiError } from './errors.js';

/**
 * The X client — OAuth 1.0a with a PIN, which is why X is reachable from a loopback build at all.
 *
 * **The flow has two steps, and the second one is the point.** X's docs describe PIN-based
 * authorisation *"for applications that cannot access or embed a web browser to redirect the user
 * after authorization"*: `POST oauth/request_token` with `oauth_callback=oob` returns a request token,
 * the user approves on X and is shown a seven-digit PIN, and that PIN is the `oauth_verifier` for
 * `POST oauth/access_token`. No callback URL is ever visited, so nothing has to be publicly reachable.
 *
 * **It is OAuth 1.0a, not 2.0.** Every request carries an HMAC-SHA1 signature over its own parameters,
 * which is the fiddliest part of this file: RFC 5849 §3.4.1.1 sorts percent-encoded pairs, §3.6 builds
 * the signing key from the *consumer secret and token secret*, and one mis-escaped `+` produces a 401
 * that looks exactly like a wrong password. `signOAuth` is the one place that is decided.
 *
 * **The v2 endpoints are used with 1.0a credentials**, which X supports and which keeps this client
 * small: v1.1 would need the same signing for a worse payload shape.
 */

const API_ORIGIN = 'https://api.x.com';
const REQUEST_TIMEOUT_MS = 20_000;

export interface XDeps {
  /** Injected in tests; `safeFetch` in production (the guard is why a custom origin is safe). */
  fetchImpl?: typeof safeFetch;
  /** The origin, overridable so a test can assert the exact URL it was asked for. */
  origin?: string;
  /** Fixed in tests, so a signature is reproducible; random in production. */
  nonce?: string;
  /** Fixed in tests, for the same reason. */
  timestamp?: number;
}

export interface XAppCredentials {
  consumerKey: string;
  consumerSecret: string;
}

export interface XTokenPair {
  token: string;
  tokenSecret: string;
}

/** What the first step hands back: the URL to open, and the request token the second step needs. */
export interface XRequestToken extends XTokenPair {
  authorizeUrl: string;
}

/** The signed-in identity, including the audience figure X reports. */
export interface XIdentity {
  id: string;
  handle: string;
  name: string;
  followersCount?: number;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * RFC 3986 percent-encoding.
 *
 * `encodeURIComponent` leaves `!'()*` alone and OAuth requires them escaped, so a parameter containing
 * any of them would sign differently from the server's reading of it. `~` is unreserved and stays.
 */
export function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * The OAuth 1.0a signature for one request.
 *
 * Exported because it is the part worth testing in isolation: given fixed inputs it must produce
 * exactly one string, and every failure mode of this protocol ends in "the server says 401".
 *
 * A JSON body is **not** part of the base string — only form-encoded bodies are, per RFC 5849 §3.4.1.3
 * — so the v2 `POST /2/tweets` call signs its query and oauth parameters alone.
 */
export function signOAuth(input: {
  method: string;
  url: string;
  consumerSecret: string;
  tokenSecret: string;
  oauth: Record<string, string>;
  /** Extra parameters that belong to a form body, when there is one. */
  params?: Record<string, string>;
}): string {
  // RFC 5849 §3.4.1.2: the base string carries the URL *without* its query, because the query
  // parameters join the signature parameter set. Signing the query inside the URL is the bug that
  // returns a 401 for a perfectly good token — and it only shows up on a request that has one.
  const parsed = new URL(input.url);
  const query: Record<string, string> = {};
  for (const [key, value] of parsed.searchParams) query[key] = value;
  parsed.search = '';

  const pairs: [string, string][] = [
    ...Object.entries(input.oauth),
    ...Object.entries(input.params ?? {}),
    ...Object.entries(query),
  ].map(([key, value]) => [percentEncode(key), percentEncode(value)]);

  // Sorted by encoded key, then by encoded value — §3.4.1.3.2.
  pairs.sort((left, right) =>
    left[0] === right[0] ? left[1].localeCompare(right[1]) : left[0].localeCompare(right[0]),
  );

  const base = `${input.method.toUpperCase()}&${percentEncode(parsed.toString())}&${percentEncode(
    pairs.map(([key, value]) => `${key}=${value}`).join('&'),
  )}`;
  const key = `${percentEncode(input.consumerSecret)}&${percentEncode(input.tokenSecret)}`;

  return createHmac('sha1', key).update(base).digest('base64');
}

/**
 * One signed call, decoded.
 *
 * A refusal goes through the shared `refusalFromStatus`, so an X 401 reads the way a Bluesky one does —
 * and 403 stays `refused` rather than `invalid-credentials`, because X returns it for a duplicate post
 * as well as for a permission the app was never granted.
 */
async function callOAuth(
  deps: XDeps,
  input: {
    method: 'GET' | 'POST';
    path: string;
    app: XAppCredentials;
    token?: string;
    tokenSecret?: string;
    /** Form parameters: signed, and sent as the body. */
    form?: Record<string, string>;
    /** Query parameters: appended to the URL (X's v2 endpoints re-read them themselves). */
    query?: Record<string, string>;
    /** A JSON body, which is not part of the signature. */
    json?: unknown;
    /** The OAuth-specific parameters this call adds, e.g. `oauth_callback`. */
    extra?: Record<string, string>;
  },
): Promise<Record<string, unknown>> {
  const origin = deps.origin ?? API_ORIGIN;
  const query = input.query ? `?${new URLSearchParams(input.query).toString()}` : '';
  const url = `${origin}${input.path}${query}`;

  // Every signed request carries these five; `extra` adds the callback or the verifier.
  const oauth: Record<string, string> = {
    oauth_consumer_key: input.app.consumerKey,
    oauth_nonce: deps.nonce ?? randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(deps.timestamp ?? Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
    ...(input.token ? { oauth_token: input.token } : {}),
    ...(input.extra ?? {}),
  };

  // `oauth_signature_method` and `oauth_version` are part of the parameter set; `oauth_signature` is
  // not (it is what we are computing).
  const signature = signOAuth({
    method: input.method,
    url,
    consumerSecret: input.app.consumerSecret,
    tokenSecret: input.tokenSecret ?? '',
    oauth,
    ...(input.form ?? {}),
  });

  const header = `OAuth ${Object.entries({ ...oauth, oauth_signature: signature })
    .map(([key, value]) => `${percentEncode(key)}="${percentEncode(value)}"`)
    .join(', ')}`;

  const headers: Record<string, string> = { Authorization: header };
  if (input.form) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (input.json !== undefined) headers['Content-Type'] = 'application/json';

  const transport = deps.fetchImpl ?? safeFetch;
  let response: Response;
  try {
    response = await transport(url, {
      method: input.method,
      headers,
      ...(input.form ? { body: new URLSearchParams(input.form).toString() } : {}),
      ...(input.json !== undefined ? { body: JSON.stringify(input.json) } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'TimeoutError';
    throw new SocialApiError(
      aborted ? 'X did not answer in time.' : `X could not be reached: ${message(error)}`,
      aborted ? 'timeout' : 'unreachable',
    );
  }

  // The legacy token endpoints answer form-encoded; v2 answers JSON. Both are read as text, then decided.
  const text = await response.text();
  if (!response.ok) {
    const parsed = safeJson(text);
    throw refusalFromStatus(response.status, detailFrom(parsed) ?? formDetail(text), 'X');
  }
  return text.trim().startsWith('{') ? safeJson(text) : Object.fromEntries(new URLSearchParams(text));
}

/** X's v2 error shape: `{ detail }`, `{ title, detail }`, or `{ errors: [{ message }] }`. */
function detailFrom(payload: Record<string, unknown>): string | undefined {
  const direct = platformMessage(payload) ?? (typeof payload.detail === 'string' ? payload.detail : undefined);
  if (direct) return direct;
  const errors = payload.errors;
  if (Array.isArray(errors)) {
    const first = errors[0] as { message?: unknown } | undefined;
    if (typeof first?.message === 'string') return first.message;
  }
  return undefined;
}

/** The OAuth endpoints answer `oauth_problem=token_rejected` in a form body rather than JSON. */
function formDetail(text: string): string | undefined {
  const parsed = Object.fromEntries(new URLSearchParams(text));
  return typeof parsed.oauth_problem === 'string' ? parsed.oauth_problem : undefined;
}

/** JSON that never throws: a non-JSON answer becomes an empty object. */
function safeJson(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Step one: a request token.
 *
 * `oauth_callback=oob` is the whole trick — it tells X to show the PIN screen instead of redirecting.
 * X still requires *a* callback URL in the app's settings; it is never used, and this is why a
 * loopback-only build can sign in at all.
 */
export async function xRequestToken(deps: XDeps, app: XAppCredentials): Promise<XRequestToken> {
  if (!app.consumerKey.trim() || !app.consumerSecret.trim()) {
    throw new SocialApiError('A consumer key and secret are both required.', 'invalid-credentials');
  }

  const payload = await callOAuth(deps, {
    method: 'POST',
    path: '/oauth/request_token',
    app,
    extra: { oauth_callback: 'oob' },
  });

  const token = typeof payload.oauth_token === 'string' ? payload.oauth_token : '';
  const tokenSecret = typeof payload.oauth_token_secret === 'string' ? payload.oauth_token_secret : '';
  if (!token || !tokenSecret) {
    throw new SocialApiError('X did not return a request token. Check the app’s key and secret.', 'refused');
  }

  return {
    token,
    tokenSecret,
    authorizeUrl: `${deps.origin ?? API_ORIGIN}/oauth/authorize?oauth_token=${encodeURIComponent(token)}`,
  };
}

/**
 * Step two: trade the PIN for the permanent token pair.
 *
 * A wrong PIN is X's `401` with no useful body, so the hint points at the PIN screen rather than at the
 * app credentials — the two failures are otherwise indistinguishable to the person looking at them.
 */
export async function xAccessToken(
  deps: XDeps,
  input: { app: XAppCredentials; request: XTokenPair; pin: string },
): Promise<XTokenPair & { userId?: string; handle?: string }> {
  const pin = input.pin.replace(/\s+/g, '');
  if (!pin) throw new SocialApiError('Enter the PIN X showed you.', 'invalid-credentials');

  const payload = await callOAuth(deps, {
    method: 'POST',
    path: '/oauth/access_token',
    app: input.app,
    token: input.request.token,
    tokenSecret: input.request.tokenSecret,
    extra: { oauth_verifier: pin },
  });

  const token = typeof payload.oauth_token === 'string' ? payload.oauth_token : '';
  const tokenSecret = typeof payload.oauth_token_secret === 'string' ? payload.oauth_token_secret : '';
  if (!token || !tokenSecret) {
    throw new SocialApiError('X did not return an access token for that PIN.', 'invalid-credentials');
  }

  return {
    token,
    tokenSecret,
    ...(typeof payload.user_id === 'string' ? { userId: payload.user_id } : {}),
    ...(typeof payload.screen_name === 'string' ? { handle: payload.screen_name } : {}),
  };
}

/** The signed-in identity, with the audience figure the connect flow reports. */
export async function xIdentity(deps: XDeps, input: { app: XAppCredentials; token: XTokenPair }): Promise<XIdentity> {
  const payload = await callOAuth(deps, {
    method: 'GET',
    path: '/2/users/me',
    app: input.app,
    token: input.token.token,
    tokenSecret: input.token.tokenSecret,
    query: { 'user.fields': 'public_metrics' },
  });

  const data = (payload.data ?? {}) as Record<string, unknown>;
  const id = typeof data.id === 'string' ? data.id : '';
  const handle = typeof data.username === 'string' ? data.username : '';
  if (!id || !handle) throw new SocialApiError('X accepted the token but returned no account.', 'refused');

  const metrics = (data.public_metrics ?? {}) as Record<string, unknown>;
  return {
    id,
    handle,
    name: typeof data.name === 'string' && data.name ? data.name : handle,
    ...(typeof metrics.followers_count === 'number' ? { followersCount: metrics.followers_count } : {}),
  };
}

/** Publish one post. The body is JSON, so it is not part of the signature. */
export async function xPost(
  deps: XDeps,
  input: { app: XAppCredentials; token: XTokenPair; text: string },
): Promise<{ id: string; url: string }> {
  const text = input.text.trim();
  if (!text) throw new SocialApiError('The post has no text to publish.', 'refused');

  const payload = await callOAuth(deps, {
    method: 'POST',
    path: '/2/tweets',
    app: input.app,
    token: input.token.token,
    tokenSecret: input.token.tokenSecret,
    json: { text },
  });

  const data = (payload.data ?? {}) as Record<string, unknown>;
  const id = typeof data.id === 'string' ? data.id : '';
  if (!id) throw new SocialApiError('X accepted the post but returned no id.', 'refused');

  return { id, url: xPostUrl(id) };
}

/** The public URL for a post id. X's own canonical form, not a guess at the account. */
export function xPostUrl(id: string): string {
  return `https://x.com/i/web/status/${id}`;
}
