import { randomBytes, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { config } from '../config.js';
import { isMobileOrigin, mobileOrigins } from './mobileOrigins.js';
import { selfOrigin } from './selfOrigin.js';

/**
 * Localhost transport security.
 *
 * The server executes code, runs HTTP skills and serves files on a loopback port,
 * and **any web page the user visits can send requests to 127.0.0.1**. "It is only
 * localhost" is therefore not a boundary, and three independent controls are
 * applied here:
 *
 * 1. **Launch token** — a per-launch secret the launcher hands to the app (and to
 *    the browser it opens). Every `/api` request and every `/ws` upgrade must
 *    present it, so a page that merely *knows the port* cannot drive the API. It
 *    travels in `X-LoFi-Studio-Token`, deliberately **not** `Authorization`: that
 *    header is the user's session, and mixing two different secrets in one header
 *    makes a leak impossible to reason about.
 * 2. **Host allowlist** — defeats DNS rebinding, where a page re-points its own
 *    hostname at 127.0.0.1 and the browser then treats the API as same-origin.
 * 3. **Origin allowlist** — a cross-site `fetch`/`XHR` always carries `Origin`;
 *    anything other than the app itself (or a configured native-app origin) is rejected.
 *
 * Two exemptions, both deliberate:
 * - `/health` needs no token, so a supervisor can probe liveness without a secret.
 * - `/api/files/**` needs no token, because browsers cannot attach headers to
 *   `<img>`/`<video>` loads. It is guarded by the Host check plus a rejection of
 *   `Sec-Fetch-Site: cross-site`, which is what a cross-site media load sends — except
 *   when the request carries a configured native-app origin, because the shell's WebView
 *   is legitimately cross-origin to the Studio.
 *
 * **The native app shell.** A Capacitor WebView loads its assets from
 * `capacitor://localhost` (iOS) or `https://localhost` (Android), so every request to a
 * Studio on the LAN is cross-origin. `services/mobileOrigins.ts` owns that list; it is
 * added to the Origin allowlist as raw strings (not through `URL.origin`, which is
 * `'null'` for a non-special scheme). The origins are not authentication — the token is
 * still required on every non-exempt path.
 */

export const TRANSPORT_TOKEN_HEADER = 'x-lofi-studio-token';

/** Query parameter for the WebSocket client, which cannot set request headers. */
export const TRANSPORT_TOKEN_QUERY = 'launchToken';

/**
 * Paths that never require the launch token.
 *
 * `/health` is for a supervisor. The four `auth` entries are the **credential-establishing**
 * endpoints and exist for one reason: a paired phone has no launcher token — that is the whole
 * point of a device credential — so it must be able to discover whether accounts exist, sign in,
 * and recover a password *before* it holds one. Without them the mobile flow is impossible: the
 * sign-in screen itself would answer 401.
 *
 * They stay safe without the token:
 * - `/api/auth/status` reports only whether auth is enforced and the password policy;
 * - `/api/auth/login` is rate-limited per IP, answers identically for an unknown address, and
 *   grants nothing without a correct password;
 * - the two reset routes are single-use, token-based, mailed through the configured SMTP account,
 *   and answer identically for every address.
 *
 * `/api/auth/register` is **not** here on purpose: creating the first (owner) account is a thing
 * the machine's own browser does, and leaving it open would let any page on the network claim a
 * fresh install before its owner does.
 */
export const TOKEN_EXEMPT_PATHS = [
  '/health',
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/password/reset/request',
  '/api/auth/password/reset/confirm',
];

/**
 * Where the externally-callable webhook trigger is mounted.
 *
 * Named here because this module owns the *exemption*, and `app.ts` owns the **body cap**
 * that goes with it — the two facts belong together, and a second literal in the app would
 * be the usual way they drift apart.
 */
export const WEBHOOK_TRIGGER_PATH = '/api/webhooks/trigger';

/**
 * Body cap for that route (1 MB), against the API's 50 MB.
 *
 * A webhook body becomes a stored workflow-run `input` and is rendered in the Jobs drawer,
 * so it is the last place that should accept a 50 MB document.
 */
export const WEBHOOK_BODY_LIMIT = '1mb';

/**
 * Prefixes that never require the launch token, each ending in `/` so a prefix cannot
 * match a longer sibling path.
 *
 * One entry, and it is deliberate: `POST /api/webhooks/trigger/:token` is called by other
 * tools (a CI job, a form service, `curl`), which cannot know a secret that is minted per
 * launch and never leaves this machine's browser. Its **own** per-webhook token is the
 * credential (S-11 in `docs/refactor/16-security-audit.md`).
 *
 * What still protects it:
 * - the **Host** allowlist (a rebinding page cannot address the API);
 * - the **Origin** allowlist — a browser cross-site request always sends `Origin` and is
 *   refused, while a server-to-server caller sends none, which is exactly the split this
 *   endpoint needs;
 * - the per-webhook token, compared in constant time, and a 404 for unknown or disabled;
 * - a 1 MB body cap and a per-IP rate limit.
 */
export const TOKEN_EXEMPT_PREFIXES = [`${WEBHOOK_TRIGGER_PATH}/`];

/** Hostnames that always name this machine. */
const LOOPBACK_HOSTNAMES = ['127.0.0.1', 'localhost', '::1', '[::1]'];

let generatedToken: string | undefined;

/**
 * The launch token.
 *
 * `LOFIAISTUDIO_LAUNCH_TOKEN` (set by the launcher, or by a test) wins; otherwise
 * one is generated for this process. Resolved per call rather than cached at
 * import so a caller that sets the variable late — a test file, `dev.mjs` — still
 * agrees with the server about which token is expected.
 */
export function launchToken(): string {
  const configured = process.env.LOFIAISTUDIO_LAUNCH_TOKEN?.trim();
  if (configured) return configured;
  generatedToken ??= randomBytes(32).toString('base64url');
  return generatedToken;
}

/** True when the launcher supplied the token rather than the process inventing one. */
export function launchTokenIsConfigured(): boolean {
  return Boolean(process.env.LOFIAISTUDIO_LAUNCH_TOKEN?.trim());
}

/**
 * Constant-time comparison of two arbitrary strings.
 *
 * `timingSafeEqual` throws on a length mismatch, so the length gate comes first: the
 * *presented* length is not secret (the caller sent it), and every comparison in this app
 * compares against a value whose length is fixed by its format.
 */
export function constantTimeEquals(expected: string, presented: string): boolean {
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(presented, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Constant-time comparison against the launcher token.
 *
 * Length differences return early: the expected length is a constant of this build, so
 * nothing secret is revealed by that branch.
 */
export function tokenMatches(candidate: string | undefined | null): boolean {
  if (!candidate) return false;
  return constantTimeEquals(launchToken(), candidate);
}

/**
 * LAN/hosted mode: an explicit opt-in that binds every interface.
 *
 * Documented risk: once bound to `0.0.0.0` the launch token is the *only* boundary
 * (host and origin allowlists are relaxed, since the app is reached by an address
 * this process cannot predict). Only use it on a network you trust.
 */
export function lanModeEnabled(): boolean {
  const value = process.env.LOFIAISTUDIO_LAN?.trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

/** Address the HTTP server binds to. Loopback unless LAN mode was opted into. */

/** Strip a port (and IPv6 brackets) from a `Host` header value. */
export function hostnameOf(hostHeader: string): string {
  const value = hostHeader.trim().toLowerCase();
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    return end === -1 ? value : value.slice(0, end + 1);
  }
  return value.split(':')[0] ?? '';
}

/** Hostnames accepted in `Host`: this machine, the app's own origins, plus opt-ins. */
export function allowedHostnames(): Set<string> {
  const allowed = new Set(LOOPBACK_HOSTNAMES);
  for (const origin of [config.frontendUrl, selfOrigin()]) {
    try {
      allowed.add(new URL(origin).hostname.toLowerCase());
    } catch {
      // A malformed FRONTEND_URL is rejected at startup; ignore it here.
    }
  }
  for (const extra of (process.env.LOFIAISTUDIO_ALLOWED_HOSTS ?? '').split(',')) {
    const hostname = extra.trim().toLowerCase();
    if (hostname) allowed.add(hostname);
  }
  return allowed;
}

/**
 * Whether a `Host` header may address this server.
 *
 * LAN mode accepts any host: the operator has already accepted that the port is
 * reachable, and the token — not the hostname — is what protects the API there.
 */
export function isHostAllowed(hostHeader: string | undefined): boolean {
  if (lanModeEnabled()) return true;
  if (!hostHeader) return false;
  return allowedHostnames().has(hostnameOf(hostHeader));
}

/** Origins allowed to call the API cross-origin: the app itself, the API's own, and the native shell's. */
export function allowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  for (const origin of [config.frontendUrl, selfOrigin()]) {
    try {
      allowed.add(new URL(origin).origin.toLowerCase());
    } catch {
      // See `allowedHostnames`.
    }
  }
  // The native shell's origins are already normalised strings. They deliberately do **not**
  // go through `new URL(origin).origin`: for a non-special scheme such as `capacitor://`,
  // that returns the opaque origin `'null'`, which would never match a WebView's header.
  for (const origin of mobileOrigins()) allowed.add(origin);
  return allowed;
}

/**
 * Whether an `Origin` header may call the API.
 *
 * A missing `Origin` is allowed: same-origin fetches, `<img>` loads and non-browser
 * clients (`curl`, the scheduler) send none, and a cross-site browser request
 * cannot omit it.
 */
export function isOriginAllowed(origin: string | undefined): boolean {
  if (lanModeEnabled()) return true;
  if (!origin) return true;
  return allowedOrigins().has(origin.trim().toLowerCase());
}

/** Media under `/api/files/**`, which `<img>`/`<video>` fetch without headers. */
export function isStaticMediaRequest(req: Request): boolean {
  // Normalised for the same reason the exemptions are: `/api/files/../users` must not be
  // read as a media request.
  const path = normalisedRequestPath(req);
  return path.startsWith('/api/files/') || path.startsWith('/files/');
}

/**
 * The token an HTTP request presents.
 *
 * Header only: browsers set it from the app's fetch interceptor, and a token in a
 * URL leaks into history, logs and referrers. The WebSocket upgrade is the single
 * exception — browsers cannot set headers there, so it reads `?launchToken=`
 * itself (see `websocket/index.ts`).
 */
export function headerToken(req: Request): string | undefined {
  const header = req.headers[TRANSPORT_TOKEN_HEADER];
  return typeof header === 'string' && header ? header : undefined;
}
/** Rejection envelope, matching the shape every API route already returns. */
function reject(res: Response, status: number, error: string): void {
  res.status(status).json({ success: false, error });
}

export interface TransportSecurityOptions {
  /**
   * Require the launch token. The app-wide pass sets this to `false`, because the
   * token is enforced where the API is mounted (`routes/api.ts`) — which is also
   * where integration tests mount it, so the guard stays under test.
   */
  requireToken?: boolean;
  /**
   * Accept a request that presents a live **device credential** (a session or personal API
   * token) instead of the launch token.
   *
   * The launch token is minted per launch and only ever exists on the machine running the
   * Studio, which is correct for a browser the launcher opens — and impossible for a phone
   * (or the Capacitor shell) that pairs with this server over the LAN. Those clients
   * authenticate with a credential the *user* holds, and this hook lets the API mount accept
   * it at the transport gate; `requireAuth` then decides what it may do.
   *
   * Deliberately injected rather than imported: this module is pure (no store, no repository)
   * so its unit tests stay filesystem-free, and the one caller that owns the auth stack is
   * the one that supplies the lookup.
   */
  acceptsDeviceCredential?: (req: Request) => boolean;
}

/**
 * Express middleware enforcing the controls described at the top of this file.
 *
 * Mounted twice: app-wide with `requireToken: false` (host + origin on every route,
 * including anything added outside `/api`) and on `/api` with the default. The
 * overlap on `/api` is a handful of string comparisons, not worth branching for.
 */
export function transportSecurity(options: TransportSecurityOptions = {}): RequestHandler {
  const requireToken = options.requireToken ?? true;

  return (req: Request, res: Response, next: NextFunction) => {
    const host = req.headers.host;
    if (!isHostAllowed(host)) {
      reject(res, 403, `Host not allowed: ${host ?? '(none)'}`);
      return;
    }

    const origin = req.headers.origin;
    if (!isOriginAllowed(typeof origin === 'string' ? origin : undefined)) {
      reject(res, 403, `Origin not allowed: ${origin}`);
      return;
    }

    // Media elements cannot send the token, so reject the cross-site case instead. A
    // native app shell is the one deliberate exception: its WebView is cross-origin to the
    // Studio, and its media elements set `crossOrigin` so the request carries the shell's
    // Origin. Any other cross-site page still gets a 403.
    if (isStaticMediaRequest(req)) {
      const mediaOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
      if (req.headers['sec-fetch-site'] === 'cross-site' && !isMobileOrigin(mediaOrigin)) {
        reject(res, 403, 'Cross-site media request rejected');
        return;
      }
      next();
      return;
    }

    if (!requireToken || isTokenExemptPath(req)) {
      next();
      return;
    }

    // A CORS preflight carries no credential by design. `apiCors` answers it before this
    // gate in the real app; this keeps a directly-mounted guard from 401ing the question.
    // It is not a data path — the actual request is still checked below.
    if (req.method === 'OPTIONS') {
      next();
      return;
    }

    if (!tokenMatches(headerToken(req)) && !options.acceptsDeviceCredential?.(req)) {
      reject(res, 401, 'Missing or invalid launch token or device credential');
      return;
    }

    next();
  };
}

/**
 * The request path, decoded and with `.`/`..` segments collapsed.
 *
 * Every token decision runs on this rather than on the raw URL, because an exemption is a
 * *prefix* and `/api/webhooks/trigger/../users` (or its `%2e%2e%2f` spelling) must not be
 * able to borrow one. Normalising first makes the prefix check mean "this path is inside
 * that route" instead of "this string starts with these characters".
 */
export function normalisedRequestPath(req: Request): string {
  const raw = ((req.originalUrl ?? req.url ?? '') as string).split('?')[0] ?? '';
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // A malformed escape stays raw; it will fail the allowlists below rather than throw.
  }

  const segments: string[] = [];
  for (const segment of decoded.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return `/${segments.join('/')}`;
}

/** True for paths that are exempt from the token (`/health`, and the webhook trigger). */
function isTokenExemptPath(req: Request): boolean {
  const path = normalisedRequestPath(req);
  if (TOKEN_EXEMPT_PATHS.includes(path) || path === '/api/health') return true;
  return TOKEN_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function bindHost(): string {
  return lanModeEnabled() ? '0.0.0.0' : '127.0.0.1';
}
