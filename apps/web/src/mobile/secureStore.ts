import { AUTH_TOKEN_STORAGE_KEY, getAuthToken, registerAuthTokenSink, setAuthToken } from '@/lib/authToken';

/**
 * The durable credential store for the native shell.
 *
 * The transport layer reads the auth token **synchronously** (every request path uses
 * `getAuthToken()`), while the platform Keychain/Keystore is asynchronous. So the token has
 * two homes:
 *
 * - the platform secure store is the durable copy, written through `registerAuthTokenSink`;
 * - `localStorage` is the session mirror the rest of the app reads, exactly as it does on
 *   the web.
 *
 * The store is an interface rather than a direct plugin import so that
 * - this phase (and every web test) can run with the localStorage fallback, and
 * - Phase 3 can register the Capacitor Keychain/Keystore implementation in one place,
 *   without the rest of the shell knowing which plugin it is.
 *
 * A failed secure write is swallowed: the session still works from the mirror, and the
 * alternative — a login that appears to fail because the Keychain was unavailable — would
 * be worse.
 */

export interface SecureStore {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

/** localStorage-backed fallback: a browser preview, and every test. */
const browserStore: SecureStore = {
  get: async (key) => {
    try {
      return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: async (key, value) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage unavailable: the mirror is still the session's source of truth.
    }
  },
  remove: async (key) => {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // See `set`.
    }
  },
};

let store: SecureStore = browserStore;

/** Register the platform-backed store. Called by the native shell before bootstrap. */
export function registerSecureStore(next: SecureStore): void {
  store = next;
}

/** Reset to the browser fallback. Tests only. */
export function resetSecureStoreForTests(): void {
  store = browserStore;
}

/**
 * Mirror every auth-token write into the durable store.
 *
 * Registered once at bootstrap. The sink's methods are synchronous from the app's point of
 * view; the asynchronous work is started here and a failure is ignored.
 */
export function installSecureAuthTokenSink(): void {
  registerAuthTokenSink({
    write: (token) => {
      void store.set(AUTH_TOKEN_STORAGE_KEY, token).catch(() => {
        // See the module note: a failed secure write does not fail the session.
      });
    },
    clear: () => {
      void store.remove(AUTH_TOKEN_STORAGE_KEY).catch(() => {
        // See `write`.
      });
    },
  });
}

/**
 * Remove the durable copy before the caller reloads.
 *
 * `clearAuthToken` removes the synchronous mirror and starts the sink's write in the
 * background. A disconnect also reloads the app, so it must wait for the Keychain/Keystore
 * removal — otherwise the next launch could hydrate the token that was just "forgotten".
 */
export async function clearSecureAuthToken(): Promise<void> {
  try {
    await store.remove(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // The local mirror is already gone; a failed platform removal is reported by the caller's
    // store, and the next successful connect overwrites the durable copy.
  }
}

/**
 * Restore the token from the durable store on launch.
 *
 * Only fills the mirror when it is empty: a token already in `localStorage` belongs to the
 * session in progress, and overwriting it with a stale secure copy would sign the user in
 * as the wrong account. Returns the token it found, for the caller's routing decision.
 */
export async function hydrateAuthTokenFromSecureStore(): Promise<string | null> {
  try {
    const token = await store.get(AUTH_TOKEN_STORAGE_KEY);
    if (token && !getAuthToken()) setAuthToken(token);
    return token;
  } catch {
    return null;
  }
}
