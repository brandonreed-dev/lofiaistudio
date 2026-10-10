import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './authStore';
import * as authService from '@/lib/services/authService';
import { clearAuthToken, getAuthToken, setAuthToken } from '@/lib/authToken';
import { installMemoryStorage } from './shared/testStorage';

vi.mock('@/lib/services/authService', () => ({
  fetchAuthStatus: vi.fn(),
  fetchCurrentUser: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
}));

installMemoryStorage();

const mocked = vi.mocked(authService);

const AUTH_STATUS_OFF = { enabled: false, registrationOpen: true, hasUsers: false };
const AUTH_STATUS_ON = { enabled: true, registrationOpen: false, hasUsers: true };

const USER = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'owner' as const,
  status: 'active' as const,
  provider: 'local',
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('useAuthStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAuthToken();
    useAuthStore.setState({ initialized: false, user: null, status: null, error: null });
  });

  it('login stores the token and current user', async () => {
    mocked.login.mockResolvedValue({ user: USER, token: 'tok-1' });

    await useAuthStore.getState().login('ada@example.com', 'password123');

    expect(getAuthToken()).toBe('tok-1');
    expect(useAuthStore.getState().user?.email).toBe('ada@example.com');
    expect(useAuthStore.getState().error).toBeNull();
  });

  it('login failure surfaces the error and leaves the session clear', async () => {
    mocked.login.mockRejectedValue(new Error('Invalid email or password'));

    await expect(useAuthStore.getState().login('ada@example.com', 'nope')).rejects.toThrow();
    expect(getAuthToken()).toBeNull();
    expect(useAuthStore.getState().error).toMatch(/Invalid email/);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it('register stores the token and user', async () => {
    mocked.register.mockResolvedValue({ user: USER, token: 'tok-reg' });

    await useAuthStore.getState().register('Ada', 'ada@example.com', 'password123');

    expect(getAuthToken()).toBe('tok-reg');
    expect(useAuthStore.getState().user?.id).toBe('u1');
  });

  it('load restores the session when a valid token exists', async () => {
    setAuthToken('tok-persist');
    mocked.fetchAuthStatus.mockResolvedValue(AUTH_STATUS_ON);
    mocked.fetchCurrentUser.mockResolvedValue(USER);

    await useAuthStore.getState().load();

    expect(useAuthStore.getState().initialized).toBe(true);
    expect(useAuthStore.getState().user?.email).toBe('ada@example.com');
    expect(useAuthStore.getState().status).toEqual(AUTH_STATUS_ON);
  });

  it('load drops a stale token and stays signed out', async () => {
    setAuthToken('tok-stale');
    mocked.fetchAuthStatus.mockResolvedValue(AUTH_STATUS_ON);
    mocked.fetchCurrentUser.mockRejectedValue(new Error('Session expired'));

    await useAuthStore.getState().load();

    expect(getAuthToken()).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().initialized).toBe(true);
  });

  it('load with auth off and no token leaves the app open', async () => {
    mocked.fetchAuthStatus.mockResolvedValue(AUTH_STATUS_OFF);

    await useAuthStore.getState().load();

    expect(useAuthStore.getState().initialized).toBe(true);
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().status).toEqual(AUTH_STATUS_OFF);
  });

  it('logout clears the token and user even when the server call fails', async () => {
    mocked.logout.mockRejectedValue(new Error('network'));
    setAuthToken('tok-x');
    useAuthStore.setState({ user: USER });

    await useAuthStore.getState().logout();

    expect(getAuthToken()).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });
});
