import { create } from 'zustand';
import type { AuthStatus, User } from '@lofiaistudio/shared';
import * as authService from '@/lib/services/authService';
import { clearAuthToken, getAuthToken, setAuthToken } from '@/lib/authToken';
import { readKnownAccounts, rememberAccount, type KnownAccount } from '@/lib/authAccounts';

interface AuthState {
  /** True after the boot check (status + session restore) has completed. */
  initialized: boolean;
  /** Current signed-in user, or null when not authenticated. */
  user: User | null;
  /** Latest auth config from the server (enabled / registrationOpen). */
  status: AuthStatus | null;
  /** Addresses this browser has signed in as — powers "Switch user". */
  knownAccounts: KnownAccount[];
  error: string | null;
  /**
   * A one-shot message for the sign-in page, e.g. "Password changed — sign in
   * again". Distinct from `error` because it describes a success.
   */
  notice: string | null;

  load: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  clearError: () => void;
  clearNotice: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  initialized: false,
  user: null,
  status: null,
  knownAccounts: [],
  error: null,
  notice: null,

  load: async () => {
    try {
      const status = await authService.fetchAuthStatus();
      const token = getAuthToken();
      let user: User | null = null;
      if (token) {
        try {
          user = await authService.fetchCurrentUser();
        } catch {
          // Stale token — drop it and require sign-in (when auth is enforced).
          clearAuthToken();
          user = null;
        }
      }
      set({ status, user, knownAccounts: readKnownAccounts(), error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to reach the server' });
    } finally {
      set({ initialized: true });
    }
  },

  login: async (email, password) => {
    set({ error: null, notice: null });
    try {
      const { user, token } = await authService.login({ email, password });
      setAuthToken(token);
      set({ user, knownAccounts: rememberAccount({ email: user.email, name: user.name }), error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Login failed' });
      throw err;
    }
  },

  register: async (name, email, password) => {
    set({ error: null, notice: null });
    try {
      const { user, token } = await authService.register({ name, email, password });
      setAuthToken(token);
      set({ user, knownAccounts: rememberAccount({ email: user.email, name: user.name }), error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Registration failed' });
      throw err;
    }
  },

  logout: async () => {
    try {
      await authService.logout();
    } catch {
      // Best-effort: always drop the local session even if the server call fails.
    }
    clearAuthToken();
    set({ user: null });
  },

  /**
   * Change the signed-in user's password.
   *
   * The server revokes **every** session for the user (including this one), so a
   * successful change ends the session here too and the caller sends the user
   * back to the sign-in form. Reporting success while holding a dead token would
   * make the next request fail with a confusing 401.
   */
  changePassword: async (currentPassword, newPassword) => {
    set({ error: null, notice: null });
    try {
      await authService.changePassword({ currentPassword, newPassword });
      clearAuthToken();
      set({
        user: null,
        notice: 'Password changed. Sign in again with your new password.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Password change failed';
      set({ error: message });
      throw err;
    }
  },

  clearError: () => set({ error: null }),
  clearNotice: () => set({ notice: null }),
}));
