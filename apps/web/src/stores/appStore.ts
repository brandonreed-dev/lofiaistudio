import { create } from 'zustand';
import type { ExecutionMode } from '@lofiaistudio/shared';

interface AppState {
  // NOTE: Navigation state (`activeView`) intentionally does NOT live here.
  // The URL is the single source of truth for navigation (see routes/router.tsx);
  // use `useActiveView()` / `pathForView()` from `@/routes` instead.
  // The `View` union and `VIEW_LABELS` live in `routes/viewTypes.ts`.
  executionMode: ExecutionMode;
  setExecutionMode: (mode: ExecutionMode) => void;
  activeCloudProvider: string | null;
  setActiveCloudProvider: (provider: string | null) => void;
  showCloudConfirmation: boolean;
  setShowCloudConfirmation: (show: boolean) => void;
  pendingCloudSwitch: boolean;
  setPendingCloudSwitch: (pending: boolean) => void;
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
}

export const useAppStore = create<AppState>((set) => ({
  executionMode: 'local',
  setExecutionMode: (mode) => set({ executionMode: mode }),

  activeCloudProvider: null,
  setActiveCloudProvider: (provider) => set({ activeCloudProvider: provider }),

  showCloudConfirmation: false,
  setShowCloudConfirmation: (show) => set({ showCloudConfirmation: show }),
  pendingCloudSwitch: false,
  setPendingCloudSwitch: (pending) => set({ pendingCloudSwitch: pending }),

  // Dark is the Studio's default. The shell hydrates the stored value from
  // `/api/settings` on boot and keeps this in sync; the old `'system'` default
  // meant a light OS made a fresh install look nothing like the design.
  theme: 'dark',
  setTheme: (theme) => set({ theme }),
}));
