import { api } from '@/lib/api';
import type {
  AuthResponse,
  AuthStatus,
  ChangePasswordRequest,
  LoginRequest,
  RegisterRequest,
  User,
} from '@lofiaistudio/shared';

/**
 * Accounts & auth API (v0.2.0). All calls go through `api()` which injects the
 * stored bearer token automatically.
 */

export function fetchAuthStatus(): Promise<AuthStatus> {
  return api<AuthStatus>('/api/auth/status');
}

export function fetchCurrentUser(): Promise<User> {
  return api<User>('/api/auth/me');
}

export function login(body: LoginRequest): Promise<AuthResponse> {
  return api<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function register(body: RegisterRequest): Promise<AuthResponse> {
  return api<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function logout(): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function changePassword(body: ChangePasswordRequest): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/api/auth/password', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}
