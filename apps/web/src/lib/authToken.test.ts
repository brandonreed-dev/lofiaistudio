import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemoryStorage } from '@/stores/shared/testStorage';
import { AUTH_TOKEN_STORAGE_KEY, clearAuthToken, getAuthToken, registerAuthTokenSink, setAuthToken } from './authToken';

/**
 * The session mirror and its durable sink.
 *
 * The app reads the token synchronously on every request, so `localStorage` stays the
 * session copy. The sink is how the shell also writes the platform Keychain; these tests
 * pin that a failed/absent sink changes nothing and that a registered one sees every write
 * and clear.
 */
beforeEach(() => {
  installMemoryStorage();
  registerAuthTokenSink(null);
});

describe('authToken', () => {
  it('reads, writes and clears the session mirror', () => {
    expect(getAuthToken()).toBeNull();

    setAuthToken('lofi_session');
    expect(getAuthToken()).toBe('lofi_session');
    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe('lofi_session');

    clearAuthToken();
    expect(getAuthToken()).toBeNull();
  });

  it('mirrors writes and clears to the registered sink', () => {
    const sink = { write: vi.fn(), clear: vi.fn() };
    registerAuthTokenSink(sink);

    setAuthToken('lofi_session');
    expect(sink.write).toHaveBeenCalledWith('lofi_session');

    clearAuthToken();
    expect(sink.clear).toHaveBeenCalledOnce();
  });

  it('works with no sink, which is the web build', () => {
    expect(() => {
      setAuthToken('session-only');
      clearAuthToken();
    }).not.toThrow();
  });
});
