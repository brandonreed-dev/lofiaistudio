import {
  comfyWorkflowService,
  type ComfyWorkflowInfo,
  type ComfyWorkflowModality,
} from '@/lib/services/comfyWorkflowService';
import type { SliceCreator, SliceImplementation } from './starredItems';

/**
 * The ComfyUI workflow library state shared by the image, video and 3D panels.
 *
 * All three stores carried the same five fields and the same two actions, verbatim; the
 * only differences are which endpoint the list comes from and where the selection is
 * persisted. Both are parameters here.
 */
export interface ComfyWorkflowSlice {
  /** Saved workflows (Studio-managed + ComfyUI-native). */
  workflows: ComfyWorkflowInfo[];
  workflowsLoading: boolean;
  workflowsError: string | null;
  fetchWorkflows: () => Promise<void>;
  /** The workflow to execute (empty = the runtime's built-in template). */
  selectedWorkflowId: string;
  setSelectedWorkflowId: (id: string) => void;
}

/**
 * ⚠️ Load-bearing key strings: users have a workflow selection stored under each of
 * these, so they are spelled out rather than derived from the modality.
 */
const WORKFLOW_ID_STORAGE_KEYS: Record<ComfyWorkflowModality, string> = {
  image: 'lofiaistudio.image.workflowId',
  video: 'lofiaistudio.video.workflowId',
  '3d': 'lofiaistudio.model3d.workflowId',
};

function readSelection(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeSelection(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {
    // Storage unavailable (private mode) — the selection stays session-only.
  }
}

/** Builds the workflow-library slice for one modality. */
export function createComfyWorkflowSlice<TStore extends object>(
  modality: ComfyWorkflowModality,
): SliceCreator<TStore, ComfyWorkflowSlice> {
  const service = comfyWorkflowService(modality);
  const storageKey = WORKFLOW_ID_STORAGE_KEYS[modality];

  const implementation: SliceImplementation<ComfyWorkflowSlice> = (set, _get) => ({
    workflows: [],
    workflowsLoading: false,
    workflowsError: null,
    selectedWorkflowId: readSelection(storageKey),

    fetchWorkflows: async () => {
      set({ workflowsLoading: true, workflowsError: null });
      try {
        const workflows = await service.list();
        set({ workflows, workflowsLoading: false });
      } catch (error) {
        set({
          workflowsError: error instanceof Error ? error.message : 'Failed to load workflows',
          workflowsLoading: false,
        });
      }
    },

    setSelectedWorkflowId: (selectedWorkflowId) => {
      writeSelection(storageKey, selectedWorkflowId);
      set({ selectedWorkflowId });
    },
  });

  return implementation as unknown as SliceCreator<TStore, ComfyWorkflowSlice>;
}
