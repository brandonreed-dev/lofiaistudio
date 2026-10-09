import { randomBytes, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { config } from '../config.js';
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
 *    anything other than the app itself is rejected.
 *
 * Two exemptions, both deliberate:
 * - `/health` needs no token, so a supervisor can probe liveness without a secret.
 * - `/api/files/**` needs no token, because browsers cannot attach headers to
 *   `<img>`/`<video>` loads. It is guarded by the Host check plus a rejection of
 *   `Sec-Fetch-Site: cross-site`, which is what a cross-site media load sends.
 */

export const TRANSPORT_TOKEN_HEADER = 'x-lofi-studio-token';

/** Query parameter for the WebSocket client, which cannot set request headers. */
export const TRANSPORT_TOKEN_QUERY = 'launchToken';

/** Paths that never require the launch token. */
export const TOKEN_EXEMPT_PATHS = ['/health'];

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
 * Constant-time comparison. Length differences return early: the expected length
 * is a constant of this build, so nothing secret is revealed by that branch.
 */
export function tokenMatches(candidate: string | undefined | null): boolean {
  if (!candidate) return false;
  const expected = Buffer.from(launchToken(), 'utf8');
  const actual = Buffer.from(candidate, 'utf8');
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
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

/** Origins allowed to call the API cross-origin: the app itself and the API's own. */
export function allowedOrigins(): Set<string> {
  const allowed = new Set<string>();
  for (const origin of [config.frontendUrl, selfOrigin()]) {
    try {
      allowed.add(new URL(origin).origin.toLowerCase());
    } catch {
      // See `allowedHostnames`.
    }
  }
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
  const path = (req.originalUrl ?? req.url ?? '').split('?')[0] ?? '';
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

    // Media elements cannot send the token, so reject the cross-site case instead.
    if (isStaticMediaRequest(req)) {
      if (req.headers['sec-fetch-site'] === 'cross-site') {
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

    if (!tokenMatches(headerToken(req))) {
      reject(res, 401, 'Missing or invalid launch token');
      return;
    }

    next();
  };
}


/** True for paths that are exempt from the token (`/health`). */
function isTokenExemptPath(req: Request): boolean {
  const path = (req.originalUrl ?? req.url ?? '').split('?')[0] ?? '';
  return TOKEN_EXEMPT_PATHS.includes(path) || path === '/api/health';
}

export function bindHost(): string {
  return lanModeEnabled() ? '0.0.0.0' : '127.0.0.1';
}
