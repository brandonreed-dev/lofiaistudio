import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changePassword, fetchAuthStatus, fetchCurrentUser, login, logout, register } from './authService';

/**
 * The auth endpoints.
 *
 * A wrong path or verb here is a broken sign-in that no component test would catch, so each call is
 * pinned to its route. `api()` injects the bearer token, which is why the service never passes one.
 */
const api = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/lib/api', () => ({ api }));

beforeEach(() => {
  api.mockClear();
});

describe('authService', () => {
  it('reads the status and the current user with GETs', () => {
    void fetchAuthStatus();
    void fetchCurrentUser();

    expect(api).toHaveBeenNthCalledWith(1, '/api/auth/status');
    expect(api).toHaveBeenNthCalledWith(2, '/api/auth/me');
  });

  it('posts the credentials to sign in and to register', () => {
    void login({ email: 'a@b.c', password: 'secret123' });
    void register({ name: 'A', email: 'a@b.c', password: 'secret123' });

    expect(api).toHaveBeenNthCalledWith(1, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.c', password: 'secret123' }),
    });
    expect(api).toHaveBeenNthCalledWith(2, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'A', email: 'a@b.c', password: 'secret123' }),
    });
  });

  it('signs out with a POST that carries no body', () => {
    void logout();

    expect(api).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
  });

  it('changes the password with a PUT, because it edits the account', () => {
    void changePassword({ currentPassword: 'old-one', newPassword: 'new-one-1' });

    expect(api).toHaveBeenCalledWith('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ currentPassword: 'old-one', newPassword: 'new-one-1' }),
    });
  });
});
