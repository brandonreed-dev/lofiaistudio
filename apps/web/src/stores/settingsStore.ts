import { create } from 'zustand';
import type { AppSettings, StoragePathsInfo } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

interface SettingsState {
  settings: AppSettings | null;
  /** Resolved on-disk locations, reported by the server (read-only). */
  storagePaths: StoragePathsInfo | null;
  isLoading: boolean;
  error: string | null;

  fetchSettings: () => Promise<void>;
  fetchStoragePaths: () => Promise<void>;
  updateSettings: (settings: Partial<AppSettings>) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: null,
  storagePaths: null,
  isLoading: false,
  error: null,

  fetchSettings: async () => {
    set({ isLoading: true, error: null });
    try {
      const settings = await api<AppSettings>('/api/settings');
      set({ settings, isLoading: false });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to fetch settings',
        isLoading: false,
      });
    }
  },

  /**
   * Storage locations are reported by the server, not stored in settings: the
   * store lives inside the directory being located, so it cannot describe its
   * own location. Deliberately does not toggle `isLoading` — this is a
   * secondary read and must not gate the whole panel.
   */
  fetchStoragePaths: async () => {
    try {
      const storagePaths = await api<StoragePathsInfo>('/api/settings/storage-paths');
      set({ storagePaths });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'Failed to fetch storage paths' });
    }
  },

  updateSettings: async (newSettings) => {
    set({ isLoading: true, error: null });
    try {
      const settings = await api<AppSettings>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(newSettings),
      });
      set({ settings, isLoading: false });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to update settings',
        isLoading: false,
      });
    }
  },
}));
