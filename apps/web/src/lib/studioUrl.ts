/**
 * The Studio's address, as the web app and the native shell use it.
 *
 * The web/PWA build is served by the Studio and uses relative URLs. The Capacitor shell
 * loads its own bundled assets from a different origin (`capacitor://localhost` on iOS,
 * `https://localhost` on Android), so every request has to be aimed at a Studio the user
 * chose. These are the pure rules behind that:
 *
 * - `parseStudioUrl` turns what a person typed into one normalised origin;
 * - `studioApiUrl` / `studioWebSocketUrl` build absolute targets;
 * - `studioMediaUrl` / `studioMediaCrossOrigin` are the **render-time** resolution for
 *   media. Stored values stay relative (`/api/files/...`), because baking a LAN address
 *   into a record would make it wrong the moment the Studio moves.
 *
 * Everything here is a no-op when no origin is configured, which is what keeps the PWA
 * and the dev server on exactly their previous behaviour.
 */

/** The result of reading an address a person typed. */
export type StudioUrlParse = { ok: true; origin: string } | { ok: false; reason: string };

/** A URL with a scheme and an authority, as opposed to a host:port someone typed. */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/** The authority part of a scheme-relative URL (used only to detect an explicit port). */
const AUTHORITY = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i;

/** A port written at the end of an authority, including `[::1]:3001`. */
const EXPLICIT_PORT = /:\d+$/;

/**
 * Parse and normalise a Studio address.
 *
 * Accepted:
 * - `http://192.168.1.20:3001`, `https://studio.tailnet.ts.net`
 * - `192.168.1.20:3001` (the scheme defaults to `http://`)
 * - a bare host (`192.168.1.20`), which becomes `http://192.168.1.20:3001`
 *
 * The port default is deliberate: the Studio's plain-HTTP LAN default is **3001**, while
 * an `https://` address keeps 443 unless a port is typed. A path prefix is refused rather
 * than half-supported — an origin with a path would make every API and media URL wrong.
 */
export function parseStudioUrl(input: string): StudioUrlParse {
  const raw = input.trim();
  if (!raw) return { ok: false, reason: 'Enter the address of the Studio.' };

  const withScheme = HAS_SCHEME.test(raw) ? raw : `http://${raw}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, reason: 'That is not a valid address.' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: 'Use an http:// or https:// address.' };
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'Remove the username and password from the address.' };
  }
  if (url.search || url.hash) {
    return { ok: false, reason: 'Use the Studio address without a query or fragment.' };
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    return { ok: false, reason: 'Use the Studio origin only — a path prefix is not supported.' };
  }
  if (!url.hostname) {
    return { ok: false, reason: 'The address has no host.' };
  }

  const authority = AUTHORITY.exec(withScheme)?.[1] ?? '';
  const hasExplicitPort = EXPLICIT_PORT.test(authority);
  if (!hasExplicitPort && url.protocol === 'http:' && !url.port) {
    url.port = '3001';
  }

  return { ok: true, origin: url.origin.toLowerCase() };
}

/** True for a URL that already carries a scheme (`http:`, `https:`, `blob:`, …). */
function isAbsoluteUrl(value: string): boolean {
  return HAS_SCHEME.test(value) || /^(data|blob|mailto|tel):/i.test(value);
}

/**
 * Aim an API path at the Studio, or leave it alone.
 *
 * With no origin this returns the path unchanged, which is the web/PWA case. An absolute
 * URL is never rewritten: a caller that built one has already decided where it goes.
 */
export function studioApiUrl(origin: string | null, path: string): string {
  if (!origin || isAbsoluteUrl(path) || path.startsWith('//')) return path;
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Build the app's `/ws` URL against the Studio (or the document's own origin). */
export function studioWebSocketUrl(origin: string | null, fallbackOrigin: string, params: URLSearchParams): string {
  const base = new URL(origin ?? fallbackOrigin);
  const protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = params.toString();
  return `${protocol}//${base.host}/ws${query ? `?${query}` : ''}`;
}

/**
 * Resolve a stored/returned media URL for display.
 *
 * Only a **root-relative** path is prefixed. `data:`, `blob:`, external `http(s):` and an
 * already-absolute Studio URL are returned untouched, so an external image in a chat
 * reply keeps working and a record never has to be rewritten.
 */
export function studioMediaUrl(origin: string | null, url: string): string;
export function studioMediaUrl(origin: string | null, url: string | undefined): string | undefined;
export function studioMediaUrl(origin: string | null, url: string | undefined): string | undefined {
  if (!origin || !url) return url;
  if (url.startsWith('/') && !url.startsWith('//')) return `${origin}${url}`;
  return url;
}

/**
 * The `crossOrigin` value a media element needs so the shell's cross-site load is allowed.
 *
 * The server's media exemption rejects a cross-site load unless its `Origin` is a
 * configured shell origin, and a `<img>`/`<video>` only sends `Origin` when it is asked
 * to. External URLs deliberately get `undefined`: requiring CORS of a third-party image
 * server would break images that used to load.
 */
export function studioMediaCrossOrigin(origin: string | null, url: string | undefined): 'anonymous' | undefined {
  if (!origin || !url) return undefined;
  if (url.startsWith('/') && !url.startsWith('//')) return 'anonymous';
  if (url.startsWith(`${origin}/`)) return 'anonymous';
  return undefined;
}

/** `{ src, crossOrigin }` for spreading onto an `img`, `video` or `audio` element. */
export function studioMediaProps(
  origin: string | null,
  url: string | undefined,
): { src: string | undefined; crossOrigin?: 'anonymous' } {
  const src = studioMediaUrl(origin, url);
  const crossOrigin = studioMediaCrossOrigin(origin, url);
  return crossOrigin ? { src, crossOrigin } : { src };
}

/**
 * Rewrite a fetch target that belongs to the Studio.
 *
 * Root-relative `/api` paths are the app's whole vocabulary; a URL on the shell's own
 * origin is handled too, because a library may build one from `window.location`. Every
 * other URL is returned unchanged.
 */
export function studioFetchUrl(href: string, origin: string, shellOrigin?: string): string {
  if (href === '/api' || href.startsWith('/api/') || href.startsWith('/api?')) {
    return `${origin}${href}`;
  }

  if (!shellOrigin) return href;

  try {
    const target = new URL(href);
    const shell = new URL(shellOrigin);
    const sameShell = target.protocol === shell.protocol && target.host === shell.host;
    if (sameShell && (target.pathname === '/api' || target.pathname.startsWith('/api/'))) {
      return `${origin}${target.pathname}${target.search}${target.hash}`;
    }
  } catch {
    // A relative URL or a malformed shell origin: not this function's business.
  }

  return href;
}

/**
 * Whether a fetch target is an API request to the Studio.
 *
 * With no origin this reproduces the original same-origin rule, which is what keeps the
 * launch token on the dev server's requests and off a third party. With an origin, the
 * absolute target (already rewritten by `studioFetchUrl`) must match it.
 */
export function isStudioApiUrl(href: string, origin: string | null): boolean {
  try {
    const base = typeof window === 'undefined' ? 'http://localhost' : window.location.href;
    const url = new URL(href, base);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return false;
    if (origin) return url.origin === origin;
    return url.origin === new URL(base).origin;
  } catch {
    return false;
  }
}
