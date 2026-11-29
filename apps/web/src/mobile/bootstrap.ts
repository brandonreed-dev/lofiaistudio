import { getAuthToken } from '@/lib/authToken';
import { getStudioOrigin } from '@/lib/studioOrigin';
import { installTransportFetch } from '@/lib/transportFetch';
import {
  hydrateAuthTokenFromSecureStore,
  installSecureAuthTokenSink,
  registerSecureStore,
  type SecureStore,
} from './secureStore';
import { markMobileShell, shellInitialHash } from './shell';

/**
 * Options the native entry supplies.
 *
 * The web build has no platform Keychain, so the default is the browser fallback. The
 * Capacitor entry passes the adapter from `apps/mobile/src/secureStore.ts`; keeping it a
 * parameter is what prevents `@capacitor/*` from becoming a web dependency.
 */
export interface MobileBootstrapOptions {
  secureStore?: SecureStore;
}

/**
 * Prepare the shell before the first render.
 *
 * Order matters:
 * 1. mark the shell, so `isMobileShell()` is true for every component;
 * 2. install the fetch interceptor, before any query can fire;
 * 3. register the durable-token sink, so the first sign-in is written to the Keychain;
 * 4. restore the token from the durable store, so a stored session is in the synchronous
 *    mirror before the router mounts.
 *
 * The service worker is deliberately **not** registered: the shell's assets are already
 * local, and a worker would only add a second cache between the app and its Studio.
 */
export async function bootstrapMobileShell(options: MobileBootstrapOptions = {}): Promise<void> {
  markMobileShell();
  installTransportFetch();
  if (options.secureStore) registerSecureStore(options.secureStore);
  installSecureAuthTokenSink();
  await hydrateAuthTokenFromSecureStore();
}

/**
 * Apply the shell's starting route and return the hash now in force.
 *
 * Called after bootstrap: a stored Studio with no credential starts at `/login`, while a
 * stored credential may resume a deep link. The rule itself is pure and tested in
 * `shell.ts`.
 */
export function applyShellInitialHash(): string {
  if (typeof window === 'undefined') return '';
  const next = shellInitialHash(getStudioOrigin(), getAuthToken(), window.location.hash);
  if (next !== window.location.hash) window.location.hash = next;
  return next;
}
