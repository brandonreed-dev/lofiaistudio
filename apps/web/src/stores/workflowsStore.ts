import { create } from 'zustand';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { normaliseWorkflowTab, type WorkflowTab, type WorkflowViewMode } from '@/components/panels/workflows/types';
import { STORAGE_KEYS } from './shared';

/**
 * The Workflows panel's view state.
 *
 * Only what genuinely crosses component boundaries lives here: the active tab,
 * the workflow being edited (the header, the canvas, the inspector, Runs and
 * Versions all read it) and the category filter the All-workflows view and the
 * Categories view share. Everything else — canvas nodes, selection, the node
 * picker, the inspector tab — is owned by the editor's own hook/parts, per
 * `docs/panel-refactor-pattern.md`.
 *
 * The tab and the selection are persisted, so reopening the panel returns to the
 * workflow you were editing (the same choice `imageStore` makes for its selected
 * workflow).
 *
 * Server state (the workflows, their runs, the skills/agents the pickers list) is
 * *not* here — that is react-query's (`lib/queries/collections.ts`).
 */
interface PersistedView {
  tab: WorkflowTab;
  selectedWorkflowId: string | null;
  view: WorkflowViewMode;
}

/** A workflow JSON handed over by another panel, waiting to be imported. */
export interface PendingWorkflowImport {
  /** The file name the text came from — the importer derives the workflow name from it. */
  name: string;
  text: string;
}

interface WorkflowsState {
  tab: WorkflowTab;
  /** `null` means "whatever the list offers first". */
  selectedWorkflowId: string | null;
  /** The All-workflows layout. Persisted; the grid is the default. */
  view: WorkflowViewMode;
  categoryFilter: string;
  /**
   * Set by the Code panel's "Import to Workflows" action, consumed by this panel.
   *
   * A cross-panel handoff rather than a URL parameter: the payload is a whole file's
   * text, which does not belong in a query string, and the panel that owns the import
   * is the one that can act on it (the same shape as the Inbox's `requestOpenMessage`).
   */
  pendingImport: PendingWorkflowImport | null;
  setTab: (tab: WorkflowTab) => void;
  setSelectedWorkflowId: (id: string | null) => void;
  setView: (view: WorkflowViewMode) => void;
  setCategoryFilter: (category: string) => void;
  /** Jump to the editor for one workflow (used by the cards and the categories view). */
  openWorkflow: (id: string) => void;
  requestImport: (pending: PendingWorkflowImport) => void;
  consumeImport: () => void;
}

// All workflows is the landing tab: the list is the panel's front door, and the editor is one
// click from it. The tab order in `WorkflowHeader` matches this.
const PERSISTED_DEFAULTS: PersistedView = { tab: 'all', selectedWorkflowId: null, view: 'grid' };

function readPersistedView(): PersistedView {
  const stored = readJsonStorage<Partial<PersistedView>>(STORAGE_KEYS.workflows.view, {});
  return {
    // A stored tab is re-validated rather than trusted: a value written by an older
    // build (the retired `marketplace` tab) or a hand-edited store would otherwise land
    // the panel on a tab that renders nothing at all.
    tab: normaliseWorkflowTab(stored.tab) ?? PERSISTED_DEFAULTS.tab,
    // Same rule for the selection: an id is a string or it is absent, so a hand-edited
    // store cannot hand the editor a non-string to look up.
    selectedWorkflowId: typeof stored.selectedWorkflowId === 'string' ? stored.selectedWorkflowId : null,
    view: stored.view === 'list' ? 'list' : 'grid',
  };
}

function persistView(state: WorkflowsState): void {
  writeJsonStorage(STORAGE_KEYS.workflows.view, {
    tab: state.tab,
    selectedWorkflowId: state.selectedWorkflowId,
    view: state.view,
  } satisfies PersistedView);
}

const persisted = readPersistedView();

export const useWorkflowsStore = create<WorkflowsState>((set, get) => ({
  tab: persisted.tab,
  selectedWorkflowId: persisted.selectedWorkflowId,
  view: persisted.view,
  categoryFilter: 'All categories',
  pendingImport: null,

  setTab: (tab) => {
    set({ tab });
    persistView(get());
  },

  setSelectedWorkflowId: (selectedWorkflowId) => {
    set({ selectedWorkflowId });
    persistView(get());
  },

  setView: (view) => {
    set({ view });
    persistView(get());
  },

  setCategoryFilter: (categoryFilter) => set({ categoryFilter }),

  openWorkflow: (id) => {
    set({ selectedWorkflowId: id, tab: 'editor' });
    persistView(get());
  },

  requestImport: (pendingImport) => set({ pendingImport, tab: 'editor' }),

  consumeImport: () => set({ pendingImport: null }),
}));
