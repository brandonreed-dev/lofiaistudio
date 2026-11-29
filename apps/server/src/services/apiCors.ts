import cors, { type CorsOptions } from 'cors';
import type { RequestHandler } from 'express';
import { isOriginAllowed } from './transportSecurity.js';

/**
 * CORS for the Studio API.
 *
 * Two callers need it, and they are the same rule:
 * - the dev server on another port, and
 * - the Capacitor shell, whose WebView origin is `capacitor://localhost` (iOS) or
 *   `https://localhost` (Android) while the Studio is on a LAN address.
 *
 * It is mounted **before** the transport gate (`app.ts`, and again by `createApiRouter`
 * so a router mounted on its own behaves the same). That ordering is load-bearing: a
 * browser preflight carries no credential by design, so a gate in front of CORS would
 * answer 401 to the question and the actual request would never be sent. The preflight
 * reveals only the allowlist decision; the real request still needs the launch token or
 * a device credential.
 *
 * `credentials` stays off: this app authenticates with a bearer header, never a cookie,
 * so allowing credentialed cross-origin requests would grant nothing and widen what a
 * mis-set `FRONTEND_URL` permits.
 */

/** How long a browser may cache a preflight answer (seconds). */
export const API_CORS_MAX_AGE_SECONDS = 600;

export function apiCors(): RequestHandler {
  const options: CorsOptions = {
    // `isOriginAllowed` is the one origin rule: the app's own origins, the configured
    // native-app origins, and — in LAN mode — whatever the operator opted into. A missing
    // Origin (curl, the scheduler) is allowed, exactly as the transport gate treats it.
    origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
    credentials: false,
    maxAge: API_CORS_MAX_AGE_SECONDS,
  };
  return cors(options);
}
