/**
 * The origin the server uses to call its own HTTP API.
 *
 * Four modules independently hardcoded `http://127.0.0.1:${port}` — three of
 * them honouring a `LOFIAI_API_SELF_ORIGIN` override and one (`scheduler`)
 * silently not: `httpSkillExecutor`, `groupChatOrchestrator`, the task
 * scheduler and the WebSocket chat handler. They must all agree, and once
 * Step 6 lands (loopback-only bind + per-launch token) this is a security
 * boundary rather than a convenience, so it is resolved in exactly one place.
 */

/** Loopback host the server binds to by default. */
export const SELF_HOST = '127.0.0.1';

/** Port used when neither an explicit port nor `PORT` is available. */
export const DEFAULT_PORT = '3001';

/**
 * Absolute origin (`http://host:port`) for self-calls.
 *
 * `LOFIAI_API_SELF_ORIGIN` wins when set (used by the test suite, and by
 * deployments behind a proxy); otherwise the loopback origin for `port`, which
 * defaults to `PORT`. Trailing slashes are stripped so callers can always
 * append a `/`-prefixed path directly.
 */
export function selfOrigin(port: string | number = process.env.PORT ?? DEFAULT_PORT): string {
  const override = process.env.LOFIAI_API_SELF_ORIGIN?.trim();
  if (override) return override.replace(/\/+$/, '');
  return `http://${SELF_HOST}:${port}`;
}
