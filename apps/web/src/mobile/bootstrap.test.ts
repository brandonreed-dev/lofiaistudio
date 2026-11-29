import { beforeEach, describe, expect, it } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { AUTH_TOKEN_STORAGE_KEY, getAuthToken, registerAuthTokenSink, setAuthToken } from '@/lib/authToken';
import { clearStudioOrigin, setStudioOrigin } from '@/lib/studioOrigin';
import { applyShellInitialHash, bootstrapMobileShell } from './bootstrap';
import { isMobileShell, resetMobileShellForTests } from './shell';
import { registerSecureStore, resetSecureStoreForTests, type SecureStore } from './secureStore';

/**
 * The shell's launch sequence and its first route.
 *
 * Bootstrap must restore the durable token **before** the router mounts (the auth gate
 * reads the synchronous mirror), and the initial-route rule must send a credential-less
 * launch to `/login` even when a deep link is in the URL.
 */
function memoryStore(initial: Record<string, string> = {}): SecureStore {
  const values = new Map(Object.entries(initial));
  return {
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
  resetMobileShellForTests();
  resetSecureStoreForTests();
  registerAuthTokenSink(null);
  clearStudioOrigin();
  window.location.hash = '';
});

describe('bootstrapMobileShell', () => {
  it('marks the shell, registers the sink and restores the durable token', async () => {
    registerSecureStore(memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'lofi_restored' }));

    await bootstrapMobileShell();

    expect(isMobileShell()).toBe(true);
    expect(getAuthToken()).toBe('lofi_restored');
  });

  it('uses the platform store the native entry passes', async () => {
    const platform = memoryStore({ [AUTH_TOKEN_STORAGE_KEY]: 'lofi_keychain' });

    await bootstrapMobileShell({ secureStore: platform });

    expect(getAuthToken()).toBe('lofi_keychain');
  });
});

describe('applyShellInitialHash', () => {
  it('starts a credential-less launch at /login, even from a deep link', () => {
    setStudioOrigin('http://studio.local:3001');
    window.location.hash = '#/agents';

    expect(applyShellInitialHash()).toBe('#/login');
    expect(window.location.hash).toBe('#/login');
  });

  it('keeps a deep link when a credential is present', () => {
    setStudioOrigin('http://studio.local:3001');
    setAuthToken('lofi_token');
    window.location.hash = '#/agents';

    expect(applyShellInitialHash()).toBe('#/agents');
  });

  it('leaves the hash alone when no Studio is connected', () => {
    window.location.hash = '#/agents';

    expect(applyShellInitialHash()).toBe('#/agents');
  });
});
