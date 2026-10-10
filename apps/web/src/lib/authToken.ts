/**
 * Bearer-session token persistence for the web app. Kept in its own module so
 * `lib/api.ts` and the WebSocket client can read it without importing the
 * auth store (avoids a circular dependency between store → service → api).
 *
 * Access is defensive by design: sandboxed iframes, privacy modes, and some
 * jsdom test setups expose a non-functional `localStorage`, and the app must
 * keep working (as an unauthenticated client) in all of them.
 */

const AUTH_TOKEN_KEY = 'localai-auth-token';

function storage(): Storage | null {
  try {
    const candidate = typeof window === 'undefined' ? null : window.localStorage;
    if (!candidate || typeof candidate.getItem !== 'function') return null;
    return candidate;
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  const store = storage();
  return store ? store.getItem(AUTH_TOKEN_KEY) : null;
}

export function setAuthToken(token: string): void {
  storage()?.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  storage()?.removeItem(AUTH_TOKEN_KEY);
}
