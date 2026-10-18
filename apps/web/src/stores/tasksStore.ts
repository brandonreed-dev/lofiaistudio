import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import type { TaskPriority } from '@lofiaistudio/shared';
import type { QuickAddColumn, TaskBoardView, TaskFilters } from '@/components/panels/tasks/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Tasks board's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the layout (the header
 * toggles it, the board/list renders it), the project and the three filters (the filter
 * bar sets them, the columns, the list and the count read them), the open card (the
 * cards and the drawer both read and write it) and the quick-add column (the header's
 * "New task" opens it, the column renders it). Everything else — the drawer's field
 * drafts, the integrations dialog — is colocated with the one component that reads it.
 *
 * The layout and the project are persisted, so reopening the panel returns to the board
 * you left (the same choice `projectsStore` and `workflowsStore` make). Filters are not:
 * a stale search that hides every card is a worse greeting than a fresh board.
 *
 * Server state (the cards themselves) is *not* here — that is react-query's
 * (`lib/queries/collections.ts`).
 */
interface PersistedView {
  view: TaskBoardView;
}

interface TasksState extends TaskFilters {
  view: TaskBoardView;
  /** The `projects` row the board is scoped to; `''` means every project. */
  projectId: string;
  selectedTaskId: string | null;
  quickAddColumn: QuickAddColumn;
  setView: (view: TaskBoardView) => void;
  setProjectId: (projectId: string) => void;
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

function readPersistedView(): { view: TaskBoardView; projectId: string } {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.tasks.view, {});
  const projectId = readJsonStorage<string>(STORAGE_KEYS.tasks.projectId, '');
  return {
    view: stored.view === 'list' ? 'list' : PERSISTED_DEFAULTS.view,
    projectId: typeof projectId === 'string' ? projectId : '',
  };
}

function persistView(state: TasksState): void {
  writeJsonStorage(STORAGE_KEYS.tasks.view, { view: state.view } satisfies PersistedView);
  writeJsonStorage(STORAGE_KEYS.tasks.projectId, state.projectId);
}
const persisted = readPersistedView();

export const useTasksStore = create<TasksState>((set, get) => ({
  ...EMPTY_FILTERS,
  view: persisted.view,
  projectId: persisted.projectId,
  selectedTaskId: null,
  quickAddColumn: null,

  setView: (view) => {
    set({ view });
    persistView(get());
  },

  setProjectId: (projectId) => {
    // Switching project drops the open card: it belongs to the board that was on screen.
    set({ projectId, selectedTaskId: null });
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
