import { create } from 'zustand';
import type { AuthStatus, User } from '@lofiaistudio/shared';
import * as authService from '@/lib/services/authService';
import { clearAuthToken, getAuthToken, setAuthToken } from '@/lib/authToken';

interface AuthState {
  /** True after the boot check (status + session restore) has completed. */
  initialized: boolean;
  /** Current signed-in user, or null when not authenticated. */
  user: User | null;
  /** Latest auth config from the server (enabled / registrationOpen). */
  status: AuthStatus | null;
  error: string | null;

  load: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  initialized: false,
  user: null,
  status: null,
  error: null,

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
      set({ status, user, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Failed to reach the server' });
    } finally {
      set({ initialized: true });
    }
  },

  login: async (email, password) => {
    set({ error: null });
    try {
      const { user, token } = await authService.login({ email, password });
      setAuthToken(token);
      set({ user, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'Login failed' });
      throw err;
    }
  },

  register: async (name, email, password) => {
    set({ error: null });
    try {
      const { user, token } = await authService.register({ name, email, password });
      setAuthToken(token);
      set({ user, error: null });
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

  clearError: () => set({ error: null }),
}));
