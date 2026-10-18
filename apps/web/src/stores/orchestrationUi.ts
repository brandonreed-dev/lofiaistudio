/**
 * UI-only orchestration state (drawers, command palette, agent chat, toasts).
 * Kept as a slice of the single `useOrchestrationStore` so the ~65 existing
 * consumer call sites remain valid; the slice boundary keeps UI concerns out
 * of the data/CRUD code. A future two-store split can build on this boundary.
 */

/**
 * The entity the quick-create drawer can edit.
 *
 * `'job'` (not `'task'`) because a *task* is now a Kanban card: the drawer creates
 * cron schedules, and the board has its own inline quick-add. See
 * `docs/tasks-board.md`.
 */
export type DrawerKind = 'agent' | 'workflow' | 'skill' | 'job' | 'project' | 'integration' | 'quick-create' | null;

export interface Toast {
  id: string;
  message: string;
}
export interface OrchestrationUiSlice {
  drawerKind: DrawerKind;
  drawerEntityId: string | null;
  commandOpen: boolean;
  agentChatOpen: boolean;
  selectedAgentChatId: string | null;
  toasts: Toast[];

  openDrawer: (kind: DrawerKind, entityId?: string | null) => void;
  closeDrawer: () => void;
  setCommandOpen: (open: boolean) => void;
  setAgentChatOpen: (open: boolean) => void;
  setSelectedAgentChatId: (id: string | null) => void;
  pushToast: (message: string) => void;
  dismissToast: (id: string) => void;
}

export interface OrchestrationUiDeps {
  /** Called after a toast is pushed (used to schedule auto-dismiss). */
  scheduleToastDismiss: (id: string) => void;
}

type SetState<T> = (partial: Partial<T> | ((state: T) => Partial<T>)) => void;

export function createOrchestrationUiSlice<TStore extends OrchestrationUiSlice>(deps: OrchestrationUiDeps) {
  return (set: SetState<TStore>): OrchestrationUiSlice => ({
    drawerKind: null,
    drawerEntityId: null,
    commandOpen: false,
    agentChatOpen: false,
    selectedAgentChatId: null,
    toasts: [],

    openDrawer: (kind, entityId = null) => set({ drawerKind: kind, drawerEntityId: entityId } as Partial<TStore>),
    closeDrawer: () => set({ drawerKind: null, drawerEntityId: null } as Partial<TStore>),
    setCommandOpen: (commandOpen) => set({ commandOpen } as Partial<TStore>),
    setAgentChatOpen: (agentChatOpen) => set({ agentChatOpen } as Partial<TStore>),
    setSelectedAgentChatId: (selectedAgentChatId) => set({ selectedAgentChatId } as Partial<TStore>),

    pushToast: (message) => {
      const id = crypto.randomUUID();
      set((state) => ({ toasts: [...state.toasts, { id, message }] }) as Partial<TStore>);
      deps.scheduleToastDismiss(id);
    },

    dismissToast: (id) =>
      set(
        (state) =>
          ({
            toasts: state.toasts.filter((toast) => toast.id !== id),
          }) as Partial<TStore>,
      ),
  });
}
