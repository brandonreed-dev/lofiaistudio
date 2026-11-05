import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { TaskPriority } from '@lofiaistudio/shared';
import type { QuickAddColumn, TaskBoardView, TaskFilters } from '@/components/panels/tasks/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Tasks board's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the layout (the header
 * toggles it, the board/list renders it), the three filters (the filter bar sets them,
 * the columns, the list and the count read them), the open card (the cards and the drawer
 * both read and write it) and the quick-add column (the header's "New task" opens it).
 * Everything else — the drawer's field drafts, the integrations dialog — is colocated with
 * the one component that reads it.
 *
 * **The project is not here.** The board used to own a `projectId`, which made it the app's
 * only project filter; that is now `projectScopeStore`, shared by every panel because the
 * Projects page is the operational hub. The retired key is read once by that store, so an
 * existing board reopens on the project it was showing.
 *
 * The layout is persisted, so reopening the panel returns to the board you left (the same
 * choice `projectsStore` and `workflowsStore` make). Filters are not: a stale search that
 * hides every card is a worse greeting than a fresh board.
 *
 * Server state (the cards themselves) is *not* here — that is react-query's
 * (`lib/queries/collections.ts`).
 */
interface PersistedView {
  view: TaskBoardView;
}

interface TasksState extends TaskFilters {
  view: TaskBoardView;
  selectedTaskId: string | null;
  quickAddColumn: QuickAddColumn;
  setView: (view: TaskBoardView) => void;
  setQuery: (query: string) => void;
  setAssignee: (assigneeId: string) => void;
  setPriority: (priority: TaskPriority | 'all') => void;
  setLabel: (label: string | 'all') => void;
  clearFilters: () => void;
  selectTask: (id: string | null) => void;
  openQuickAdd: (column: QuickAddColumn) => void;
}

const PERSISTED_DEFAULTS: PersistedView = { view: 'board' };

const EMPTY_FILTERS: TaskFilters = { query: '', assigneeId: '', priority: 'all', label: 'all' };

function readPersistedView(): TaskBoardView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.tasks.view, {});
  return stored.view === 'list' ? 'list' : PERSISTED_DEFAULTS.view;
}

function persistView(state: TasksState): void {
  writeJsonStorage(STORAGE_KEYS.tasks.view, { view: state.view } satisfies PersistedView);
}
const persistedView = readPersistedView();

export const useTasksStore = create<TasksState>((set, get) => ({
  ...EMPTY_FILTERS,
  view: persistedView,
  selectedTaskId: null,
  quickAddColumn: null,

  setView: (view) => {
    set({ view });
    persistView(get());
  },

  setQuery: (query) => set({ query }),
  setAssignee: (assigneeId) => set({ assigneeId }),
  setPriority: (priority) => set({ priority }),
  setLabel: (label) => set({ label }),
  clearFilters: () => set({ ...EMPTY_FILTERS }),
  selectTask: (selectedTaskId) => set({ selectedTaskId }),
  openQuickAdd: (quickAddColumn) => set({ quickAddColumn }),
}));
