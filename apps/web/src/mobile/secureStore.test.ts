import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import {
  AUTH_TOKEN_STORAGE_KEY,
  clearAuthToken,
  getAuthToken,
  registerAuthTokenSink,
  setAuthToken,
} from '@/lib/authToken';
import {
  hydrateAuthTokenFromSecureStore,
  clearSecureAuthToken,
  installSecureAuthTokenSink,
  registerSecureStore,
  resetSecureStoreForTests,
  type SecureStore,
} from './secureStore';

/**
 * The Keychain seam.
 *
 * The durable store is asynchronous; the app reads the token synchronously. These tests
 * pin both halves: every write reaches the durable copy, and a copy found at launch fills
 * the mirror without overwriting a session already in progress.
 */
function memoryStore(initial: Record<string, string> = {}): SecureStore & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => {
      values.set(key, value);
    },
    remove: async (key) => {
      values.delete(key);
    },
  };
}

beforeEach(() => {
  installMemoryStorage();
  resetSecureStoreForTests();
  registerAuthTokenSink(null);
});

describe('the secure-token sink', () => {
  it('mirrors a sign-in into the durable store', async () => {
    const store = memoryStore();
    registerSecureStore(store);
    installSecureAuthTokenSink();

    setAuthToken('lofi_device');

    await vi.waitFor(() => expect(store.values.get(AUTH_TOKEN_STORAGE_KEY)).toBe('lofi_device'));
    expect(getAuthToken()).toBe('lofi_device');
  });

  it('mirrors a sign-out as a removal', async () => {
    const store = memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'old' });
    registerSecureStore(store);
    installSecureAuthTokenSink();

    clearAuthToken();

    await vi.waitFor(() => expect(store.values.has(AUTH_TOKEN_STORAGE_KEY)).toBe(false));
    expect(getAuthToken()).toBeNull();
  });

  it('survives a secure store that throws', async () => {
    const broken: SecureStore = {
      get: async () => {
        throw new Error('Keychain unavailable');
      },
      set: async () => {
        throw new Error('Keychain unavailable');
      },
      remove: async () => {
        throw new Error('Keychain unavailable');
      },
    };
    registerSecureStore(broken);
    installSecureAuthTokenSink();

    expect(() => setAuthToken('still-works')).not.toThrow();
    await expect(hydrateAuthTokenFromSecureStore()).resolves.toBeNull();
    expect(getAuthToken()).toBe('still-works');
  });
});

describe('clearSecureAuthToken', () => {
  it('removes the durable copy before the caller reloads', async () => {
    const store = memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'lofi_device' });
    registerSecureStore(store);

    await clearSecureAuthToken();

    expect(store.values.has(AUTH_TOKEN_STORAGE_KEY)).toBe(false);
  });

  it('does not throw when the durable store cannot remove', async () => {
    registerSecureStore({
      get: async () => null,
      set: async () => undefined,
      remove: async () => {
        throw new Error('Keychain unavailable');
      },
    });

    await expect(clearSecureAuthToken()).resolves.toBeUndefined();
  });
});

describe('hydrateAuthTokenFromSecureStore', () => {
  it('fills an empty mirror from the durable store', async () => {
    const store = memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'restored' });
    registerSecureStore(store);

    await expect(hydrateAuthTokenFromSecureStore()).resolves.toBe('restored');
    expect(getAuthToken()).toBe('restored');
  });

  it('never overwrites a token already in the session mirror', async () => {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, 'current');
    const store = memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'stale' });
    registerSecureStore(store);

    await expect(hydrateAuthTokenFromSecureStore()).resolves.toBe('stale');
    expect(getAuthToken()).toBe('current');
  });
});
