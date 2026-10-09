import { getTransportToken } from './transportToken';

/** Header the server expects; kept in step with `services/transportSecurity.ts`. */
const TRANSPORT_TOKEN_HEADER = 'X-LoFi-Studio-Token';

/** Marks an already-wrapped `fetch`, so installing twice cannot stack wrappers. */
const WRAPPED = Symbol.for('lofi.transportFetch');

/** True for a same-origin request to `/api/...` — the only place the token belongs. */
function isOwnApiRequest(input: RequestInfo | URL): boolean {
  try {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.href);
    return url.origin === window.location.origin && url.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

/**
 * Add the launcher's transport token to every same-origin API request.
 *
 * The app has a dozen-plus direct `fetch('/api/...')` call sites outside
 * `lib/api.ts` (panels loading their own data). Threading the token through each of
 * them — and trusting the next author to remember — fails as a bare 401, so
 * `fetch` is wrapped once at startup instead. `lib/api.ts` also sets the header
 * itself, so non-window callers and tests behave identically.
 *
 * Anything that is not this origin's `/api` is passed through untouched: the token
 * must never travel to a third-party URL.
 */
export function installTransportFetch(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if ((window.fetch as { [WRAPPED]?: boolean })[WRAPPED]) return;

  const original = window.fetch.bind(window);
  const wrapped = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const token = getTransportToken();
    if (!token || !isOwnApiRequest(input)) return original(input, init);

    const headers = new Headers(init?.headers);
    if (!headers.has(TRANSPORT_TOKEN_HEADER)) headers.set(TRANSPORT_TOKEN_HEADER, token);
    return original(input, { ...init, headers });
  };
  (wrapped as { [WRAPPED]?: boolean })[WRAPPED] = true;
  window.fetch = wrapped;
}
