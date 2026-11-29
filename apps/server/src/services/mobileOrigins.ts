/**
 * Origins the native app shell calls the API from.
 *
 * The Studio's server cannot run on a phone, so the Capacitor shell is a **client**: it
 * loads its own bundled assets and drives a Studio running on a computer over the LAN (or
 * a tunnel). A WebView is not same-origin with that Studio, so its requests are
 * cross-origin and must be named in the `Origin` allowlist.
 *
 * Two origins, one per platform, are the defaults:
 * - iOS: `capacitor://localhost` (Capacitor's default scheme)
 * - Android: `https://localhost` (Capacitor's default `androidScheme`)
 *
 * `LOFIAISTUDIO_MOBILE_ORIGINS` **replaces** the list. That is what makes the defaults
 * removable rather than permanently granted. A blank value means "the defaults" (so
 * copying `.env.example` is safe); `none` or `off` disables the extra origins.
 *
 * The comparison is a **string** comparison, deliberately. `new URL('capacitor://localhost').origin`
 * is `'null'` — the URL parser gives a non-special scheme an opaque origin — so building
 * this list through `URL.origin` would add `'null'` and never match the header a WebView
 * sends. See `docs/context/security.md`.
 *
 * These origins are not authentication: any native app can send an `Origin` header it
 * chooses. What protects the Studio is the session or `lofi_` device token, which the
 * transport gate still requires. `docs/context/mobile.md` states the split in full.
 */

/** Environment variable that replaces the default list. */
export const MOBILE_ORIGINS_ENV = 'LOFIAISTUDIO_MOBILE_ORIGINS';

/** Capacitor's WebView origins: iOS first, Android second. */
export const DEFAULT_MOBILE_ORIGINS = ['capacitor://localhost', 'https://localhost'] as const;

/** Values that mean "no extra origins", spelled out rather than inferred from an empty list. */
const DISABLED_VALUES = new Set(['none', 'off']);

/** Schemes whose URL origin is opaque, so a string comparison can never be meaningful. */
const OPAQUE_SCHEMES = new Set(['file:', 'data:', 'javascript:', 'blob:', 'about:']);

/**
 * Normalise one configured origin, or `null` when it is not an origin.
 *
 * An origin here is a scheme, a host and an optional port — no path, query, hash or
 * credentials. A trailing slash is allowed because that is how people paste it, and the
 * port is kept (the URL parser already drops a default port, which is what the `Origin`
 * header itself does, so a match stays exact).
 */
export function normaliseMobileOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (OPAQUE_SCHEMES.has(url.protocol)) return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  if (url.pathname !== '' && url.pathname !== '/') return null;
  if (!url.host) return null;

  return `${url.protocol}//${url.host}`.toLowerCase();
}

/**
 * The effective list for a value from the environment.
 *
 * - absent or blank → the two Capacitor defaults;
 * - `none` / `off` → an empty list (the shell is refused);
 * - anything else → the valid origins in it, deduplicated, replacing the defaults.
 *
 * Invalid entries are dropped rather than guessed at; the startup log prints the
 * effective list, which is where a typo becomes visible.
 */
export function parseMobileOrigins(value: string | undefined): string[] {
  if (value === undefined || value.trim() === '') return [...DEFAULT_MOBILE_ORIGINS];

  const trimmed = value.trim();
  if (DISABLED_VALUES.has(trimmed.toLowerCase())) return [];

  const origins: string[] = [];
  for (const entry of trimmed.split(',')) {
    const origin = normaliseMobileOrigin(entry);
    if (origin && !origins.includes(origin)) origins.push(origin);
  }
  return origins;
}

/**
 * The effective list right now.
 *
 * Read per call, like `LOFIAISTUDIO_LAN` and the launch token: a test, or an operator who
 * changes the file and restarts only the reader, is answered by the value in force at the
 * time of the request rather than one captured at import.
 */
export function mobileOrigins(): string[] {
  return parseMobileOrigins(process.env[MOBILE_ORIGINS_ENV]);
}

/** Whether an `Origin` header names one of the configured native-app origins. */
export function isMobileOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  const normalised = normaliseMobileOrigin(origin);
  return normalised !== null && mobileOrigins().includes(normalised);
}
