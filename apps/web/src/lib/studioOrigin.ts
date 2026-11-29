import { parseStudioUrl } from './studioUrl';

/**
 * Where the native shell remembers the Studio it was connected to.
 *
 * This is **not** a secret and is not in the Keychain: it is the address the user typed,
 * and the connect screen shows it. It is stored synchronously because the transport layer
 * reads it on every request (the same reason the auth token has a synchronous mirror in
 * `authToken.ts`).
 *
 * A stored value is re-validated on every read. A stale or hand-edited value falls back to
 * "not connected" — which lands on the connect screen — rather than letting one bad string
 * break every request. This is the same rule the project scope store applies to a project
 * id that no longer exists.
 */

export const STUDIO_ORIGIN_STORAGE_KEY = 'lofi-studio-origin';

function storage(): Storage | null {
  try {
    const candidate = typeof window === 'undefined' ? null : window.localStorage;
    if (!candidate || typeof candidate.getItem !== 'function') return null;
    return candidate;
  } catch {
    return null;
  }
}

/** The connected Studio's origin, or `null` in the web/PWA build. */
export function getStudioOrigin(): string | null {
  const store = storage();
  const raw = store?.getItem(STUDIO_ORIGIN_STORAGE_KEY);
  if (!raw) return null;

  const parsed = parseStudioUrl(raw);
  if (!parsed.ok) {
    store?.removeItem(STUDIO_ORIGIN_STORAGE_KEY);
    return null;
  }
  return parsed.origin;
}

/** Store a Studio origin, normalised. An invalid address is never written. */
export function setStudioOrigin(origin: string): void {
  const parsed = parseStudioUrl(origin);
  if (!parsed.ok) return;
  storage()?.setItem(STUDIO_ORIGIN_STORAGE_KEY, parsed.origin);
}

/** Forget the Studio. The credential is cleared separately by `clearAuthToken()`. */
export function clearStudioOrigin(): void {
  storage()?.removeItem(STUDIO_ORIGIN_STORAGE_KEY);
}
