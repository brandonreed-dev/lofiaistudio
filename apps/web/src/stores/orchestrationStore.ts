import { create } from 'zustand';
import {
  createOrchestrationUiSlice,
  type DrawerKind,
  type DrawerTab,
  type OrchestrationUiSlice,
  type Toast,
} from './orchestrationUi';

/**
 * UI-only orchestration state: drawers, command palette, agent chat and toasts.
 *
 * The collections and the CRUD that used to live here are server state and now live in
 * `lib/queries/collections.ts`. The store keeps its name and hook so the ~65 UI-only
 * consumer call sites stay valid.
 */

// Re-exported for backward compatibility with existing `@/stores/orchestrationStore` imports.
export type { DrawerKind, DrawerTab, Toast };

type OrchestrationState = OrchestrationUiSlice;

export const useOrchestrationStore = create<OrchestrationState>((set, get) => ({
  ...createOrchestrationUiSlice<OrchestrationState>({
    scheduleToastDismiss: (id) => window.setTimeout(() => get().dismissToast(id), 2600),
  })(set),
}));
