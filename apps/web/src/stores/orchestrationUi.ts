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

/**
 * Which surface of a drawer is showing.
 *
 * Two panels use this: the Agents editor is a tabbed lightbox
 * (Overview / Configure / Runs), so the opener has to say which tab to land on —
 * a card click means "look at this agent", the Edit button means "change it" —
 * and the Integrations editor is a tabbed lightbox too (Credentials / Sync), so
 * a row's "Configure" button and its "Test" button can land on different tabs.
 * Other kinds ignore it, and `openDrawer` picks a sensible default.
 */
export type DrawerTab =
  | 'overview'
  | 'configure'
  | 'runs'
  | 'credentials'
  | 'sync'
  /** The Skills editor's own tabs — it is the fourth panel with a panel-owned lightbox. */
  | 'definition'
  | 'test'
  | 'versions';

/** The tab a drawer opens on when the caller does not say. */
export const DEFAULT_DRAWER_TAB: DrawerTab = 'overview';

export interface Toast {
  id: string;
  message: string;
}
export interface OrchestrationUiSlice {
  drawerKind: DrawerKind;
  drawerEntityId: string | null;
  drawerTab: DrawerTab;
  commandOpen: boolean;
  agentChatOpen: boolean;
  selectedAgentChatId: string | null;
  toasts: Toast[];

  /**
   * Open a drawer. `entityId` selects the row to edit (omit it to create one),
   * and `tab` picks the surface — defaulting to the row's first tab, or the
   * editor when there is no row yet.
   */
  openDrawer: (kind: DrawerKind, entityId?: string | null, tab?: DrawerTab) => void;
  closeDrawer: () => void;
  setDrawerTab: (tab: DrawerTab) => void;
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
    drawerTab: DEFAULT_DRAWER_TAB,
    commandOpen: false,
    agentChatOpen: false,
    selectedAgentChatId: null,
    toasts: [],

    openDrawer: (kind, entityId = null, tab) =>
      set({
        drawerKind: kind,
        drawerEntityId: entityId,
        // No row yet means the create form, which is the editor rather than a tab.
        drawerTab: tab ?? (entityId ? DEFAULT_DRAWER_TAB : 'configure'),
      } as Partial<TStore>),
    closeDrawer: () =>
      set({ drawerKind: null, drawerEntityId: null, drawerTab: DEFAULT_DRAWER_TAB } as Partial<TStore>),
    setDrawerTab: (drawerTab) => set({ drawerTab } as Partial<TStore>),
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
