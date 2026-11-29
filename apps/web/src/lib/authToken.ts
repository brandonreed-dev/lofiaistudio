/**
 * Bearer-session token persistence for the web app. Kept in its own module so
 * `lib/api.ts` and the WebSocket client can read it without importing the
 * auth store (avoids a circular dependency between store → service → api).
 *
 * Access is defensive by design: sandboxed iframes, privacy modes, and some
 * jsdom test setups expose a non-functional `localStorage`, and the app must
 * keep working (as an unauthenticated client) in all of them.
 *
 * The optional **sink** is what the native shell uses to keep a durable copy in the
 * platform Keychain/Keystore. It is deliberately synchronous: the transport layer reads
 * the token synchronously on every request, so the sink hands the value to the
 * asynchronous secure store and does not make the rest of the app wait. The local
 * `localStorage` value remains the session mirror, exactly as it was on the web.
 */

export const AUTH_TOKEN_STORAGE_KEY = 'localai-auth-token';

/** A durable copy of the token, outside the WebView's storage. */
export interface AuthTokenSink {
  write: (token: string) => void;
  clear: () => void;
}

let sink: AuthTokenSink | null = null;

/**
 * Register the durable copy. The shell registers one after it has opened the secure
 * store; the web build registers none, and the sink stays a no-op.
 */
export function registerAuthTokenSink(next: AuthTokenSink | null): void {
  sink = next;
}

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
  return store ? store.getItem(AUTH_TOKEN_STORAGE_KEY) : null;
}

export function setAuthToken(token: string): void {
  storage()?.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  sink?.write(token);
}

export function clearAuthToken(): void {
  storage()?.removeItem(AUTH_TOKEN_STORAGE_KEY);
  sink?.clear();
}
