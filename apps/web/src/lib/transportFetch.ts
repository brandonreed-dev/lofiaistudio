import { getStudioOrigin } from './studioOrigin';
import { getTransportToken } from './transportToken';
import { isStudioApiUrl, studioFetchUrl } from './studioUrl';

/** Header the server expects; kept in step with `services/transportSecurity.ts`. */
const TRANSPORT_TOKEN_HEADER = 'X-LoFi-Studio-Token';

/** Marks an already-wrapped `fetch`, so installing twice cannot stack wrappers. */
const WRAPPED = Symbol.for('lofi.transportFetch');

/** The URL a fetch input names, or `null` for an input this wrapper cannot rewrite. */
function hrefOf(input: RequestInfo | URL): string | null {
  if (typeof input === 'string') return input;
  if (typeof URL !== 'undefined' && input instanceof URL) return input.href;
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return null;
}

/** Only strings and `URL`s are rewritten; a `Request` carries its URL immutably. */
function canRewrite(input: RequestInfo | URL): boolean {
  return typeof input === 'string' || (typeof URL !== 'undefined' && input instanceof URL);
}

/**
 * Point the app's API requests at the Studio and add the launcher's transport token.
 *
 * Two jobs, one wrapper, because both must happen before any panel's request:
 *
 * - **The native shell's origin.** The web/PWA build is served by the Studio, so relative
 *   `/api` URLs are already right. A Capacitor shell is not: it loads bundled assets from
 *   `capacitor://localhost` (iOS) or `https://localhost` (Android), so `fetch('/api/...')`
 *   would ask the shell's own asset server. When a Studio origin is configured, a
 *   root-relative `/api` target is rewritten to it. This is what lets the dozen-plus direct
 *   `fetch('/api/...')` call sites keep working without each one learning about origins.
 * - **The launcher's token.** The server requires it on every `/api` request, and it must
 *   never travel to a third-party URL. It is added only when the (possibly rewritten)
 *   target is the Studio's API. In the shell there is no launch token at all — a paired
 *   device holds a session or `lofi_` token instead — so this is a no-op there.
 *
 * `Request` objects are passed through untouched: this app builds API requests from
 * strings, and rewriting an immutable `Request` would need a clone with its own body
 * semantics for no caller's benefit.
 */
export function installTransportFetch(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  if ((window.fetch as { [WRAPPED]?: boolean })[WRAPPED]) return;

  const original = window.fetch.bind(window);
  const wrapped = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const origin = getStudioOrigin();
    let target: RequestInfo | URL = input;

    if (origin && canRewrite(input)) {
      const href = hrefOf(input);
      if (href !== null) {
        const rewritten = studioFetchUrl(href, origin, window.location.origin);
        if (rewritten !== href) target = rewritten;
      }
    }

    const token = getTransportToken();
    const href = hrefOf(target);
    if (!token || href === null || !isStudioApiUrl(href, origin)) return original(target, init);

    const headers = new Headers(init?.headers);
    if (!headers.has(TRANSPORT_TOKEN_HEADER)) headers.set(TRANSPORT_TOKEN_HEADER, token);
    return original(target, { ...init, headers });
  };
  (wrapped as { [WRAPPED]?: boolean })[WRAPPED] = true;
  window.fetch = wrapped;
}
