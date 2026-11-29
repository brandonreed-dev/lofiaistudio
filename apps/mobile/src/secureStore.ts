import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

/**
 * The platform half of the durable credential seam.
 *
 * `apps/web` owns the seam (`SecureStore`, the write-through sink and the synchronous
 * `localStorage` mirror); this adapter is the Capacitor side of it. It lives here, not in
 * the web package, so `@capacitor/*` imports never enter the browser bundle's dependency
 * graph except through the shell entry.
 *
 * The plugin is Keychain-backed on iOS and EncryptedSharedPreferences-backed on Android.
 * Its `get` throws when the key does not exist, which is a normal first launch rather than
 * an error; `remove` is likewise idempotent.
 */
export interface KeychainStore {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

/** Keep the app's keys in their own namespace inside the shared secure store. */
const KEY_PREFIX = 'lofi.';

export function createSecureStorage(): KeychainStore {
  return {
    get: async (key) => {
      try {
        const { value } = await SecureStoragePlugin.get({ key: KEY_PREFIX + key });
        return value;
      } catch {
        // A missing key is the first launch, not a failure.
        return null;
      }
    },
    set: async (key, value) => {
      await SecureStoragePlugin.set({ key: KEY_PREFIX + key, value });
    },
    remove: async (key) => {
      try {
        await SecureStoragePlugin.remove({ key: KEY_PREFIX + key });
      } catch {
        // Already absent: removal is idempotent from the app's point of view.
      }
    },
  };
}
