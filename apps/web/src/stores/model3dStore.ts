import { create } from 'zustand';
import type { Model3DGenerationParams } from '@lofiaistudio/shared';
import { DEFAULT_3D_PARAMS } from '@lofiaistudio/shared';
import {
  fetchComfyWorkflows,
  type ComfyWorkflowInfo,
} from '@/lib/services/model3dService';
import {
  createGalleryDisplaySlice,
  createSavedConfigsSlice,
  createStarredSlice,
  STORAGE_KEYS,
  type GalleryDisplaySlice,
  type SavedConfigsSlice,
  type StarredSlice,
} from './shared';

/** localStorage key for the selected ComfyUI workflow. */
const WORKFLOW_STORAGE_KEY = 'lofiaistudio.model3d.workflowId';

/**
 * Best-effort output format from a filename, used when a 3D file arrives from
 * outside the generator (e.g. opened from the Storage panel). The viewer keys
 * off `params.format`, so an unknown extension falls back to the glb default.
 */
function formatFromFilename(name: string): Model3DGenerationParams['format'] {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'gltf') return 'glb'; // model-viewer renders both; glb is closest
  if (ext === 'obj' || ext === 'ply' || ext === 'splat') return ext;
  return 'glb';
}

function readWorkflowIdStorage(): string {
  try {
    return localStorage.getItem(WORKFLOW_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeWorkflowIdStorage(id: string): void {
  try {
    localStorage.setItem(WORKFLOW_STORAGE_KEY, id);
  } catch {
    // Storage unavailable (private mode) — selection stays session-only.
  }
}

export interface GeneratedModel3D {
  id: string;
  url: string;
  prompt: string;
  negativePrompt?: string;
  params: Model3DGenerationParams;
  modelId: string;
  timestamp: Date;
  seed?: number;
}

export interface SavedModel3DConfig {
  id: string;
  name: string;
  prompt: string;
  negativePrompt: string;
  mode: 'text-to-3d' | 'image-to-3d';
  params: Model3DGenerationParams;
  createdAt: string;
}

export interface Model3DPresetConfig {
  id: string;
  name: string;
  label: string;
  params: Partial<Model3DGenerationParams>;
}

export const MODEL3D_PRESET_CONFIGS: Model3DPresetConfig[] = [
  { id: 'quality', name: 'High Quality', label: 'Quality', params: { steps: 40, cfgScale: 8, textureResolution: 2048 } },
  { id: 'fast', name: 'Fast Draft', label: 'Fast', params: { steps: 15, cfgScale: 6, textureResolution: 512 } },
  { id: 'balanced', name: 'Balanced', label: 'Balanced', params: { steps: 25, cfgScale: 7.5, textureResolution: 1024 } },
];

/** @legacy alias re-exported from shared */
export type Model3DDensity = 'compact' | 'comfortable' | 'spacious';

interface Model3DState
  extends GalleryDisplaySlice<'grid' | 'single'>,
    StarredSlice,
    SavedConfigsSlice<SavedModel3DConfig> {
  // Parameters
  params: Model3DGenerationParams;
  setParams: (params: Partial<Model3DGenerationParams>) => void;

  // Prompts
  prompt: string;
  setPrompt: (prompt: string) => void;
  negativePrompt: string;
  setNegativePrompt: (prompt: string) => void;

  // Mode
  mode: 'text-to-3d' | 'image-to-3d';
  setMode: (mode: 'text-to-3d' | 'image-to-3d') => void;

  // Reference image for image-to-3d
  referenceImage: string | null;
  setReferenceImage: (image: string | null) => void;
  referenceImageFile: File | null;
  setReferenceImageFile: (file: File | null) => void;

  // Generation state
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;

  // ── ComfyUI workflow library ─────────────────────────────────────────
  /** Saved workflows (Studio-managed + ComfyUI-native). */
  workflows: ComfyWorkflowInfo[];
  workflowsLoading: boolean;
  workflowsError: string | null;
  fetchWorkflows: () => Promise<void>;
  /** The workflow to execute (empty = runtime's built-in template). */
  selectedWorkflowId: string;
  setSelectedWorkflowId: (id: string) => void;

  // Generated models
  models: GeneratedModel3D[];
  addModels: (models: GeneratedModel3D[]) => void;
  /**
   * Registers an external 3D file (e.g. a mesh opened from the Storage panel)
   * as a history entry so it can be inspected in the viewer. Re-opening the
   * same URL focuses the existing entry instead of duplicating it.
   */
  addExternalModel: (url: string, name: string) => void;
  removeModel: (id: string) => void;
  clearModels: () => void;

  // Selected model for viewing
  selectedModel: GeneratedModel3D | null;
  setSelectedModel: (model: GeneratedModel3D | null) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string,
    mode: 'text-to-3d' | 'image-to-3d',
    params: Model3DGenerationParams
  ) => void;
  loadConfigIntoGenerator: (config: SavedModel3DConfig) => void;
}

export const useModel3DStore = create<Model3DState>()((set, get, api) => ({
  // Parameters
  params: { ...DEFAULT_3D_PARAMS },
  setParams: (newParams) => set((state) => ({
    params: { ...state.params, ...newParams }
  })),

  // Prompts
  prompt: '',
  setPrompt: (prompt) => set({ prompt }),
  negativePrompt: '',
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),

  // Mode
  mode: 'text-to-3d',
  setMode: (mode) => set({ mode }),

  // Reference image
  referenceImage: null,
  setReferenceImage: (referenceImage) => set({ referenceImage }),
  referenceImageFile: null,
  setReferenceImageFile: (referenceImageFile) => set({ referenceImageFile }),

  // Generation state
  isGenerating: false,
  setIsGenerating: (isGenerating) => set({ isGenerating }),

  // ComfyUI workflow library
  workflows: [],
  workflowsLoading: false,
  workflowsError: null,
  selectedWorkflowId: readWorkflowIdStorage(),
  fetchWorkflows: async () => {
    set({ workflowsLoading: true, workflowsError: null });
    try {
      const workflows = await fetchComfyWorkflows();
      set({ workflows, workflowsLoading: false });
    } catch (error) {
      set({
        workflowsError: error instanceof Error ? error.message : 'Failed to load workflows',
        workflowsLoading: false,
      });
    }
  },
  setSelectedWorkflowId: (selectedWorkflowId) => {
    writeWorkflowIdStorage(selectedWorkflowId);
    set({ selectedWorkflowId });
  },

  // Generated models
  models: [],
  addModels: (newModels) => set((state) => ({
    models: [...newModels, ...state.models]
  })),
  addExternalModel: (url, name) => set((state) => {
    const existing = state.models.find((m) => m.url === url);
    if (existing) return { selectedModel: existing };
    const entry: GeneratedModel3D = {
      id: `storage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      url,
      prompt: name,
      params: { format: formatFromFilename(name) },
      modelId: 'storage',
      timestamp: new Date(),
    };
    return { models: [entry, ...state.models], selectedModel: entry };
  }),
  removeModel: (id) => set((state) => ({
    models: state.models.filter((m) => m.id !== id),
    selectedModel: state.selectedModel?.id === id ? null : state.selectedModel,
  })),
  clearModels: () => set({ models: [], selectedModel: null }),

  // Selected model
  selectedModel: null,
  setSelectedModel: (selectedModel) => set({ selectedModel }),

  // Shared slices: display, starring, saved configs
  ...createGalleryDisplaySlice<Model3DState, 'grid' | 'single'>({ defaultViewMode: 'grid' })(set, get, api),
  ...createStarredSlice<Model3DState>({ storageKey: STORAGE_KEYS.model3d.starredIds })(set, get, api),
  ...createSavedConfigsSlice<Model3DState, SavedModel3DConfig>({
    storageKey: STORAGE_KEYS.model3d.savedConfigs,
  })(set, get, api),

  // Legacy public alias over the shared configs slice
  saveConfig: (name, prompt, negativePrompt, mode, params) => {
    get().addSavedConfig({ name, prompt, negativePrompt, mode, params: { ...params } });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      prompt: config.prompt,
      negativePrompt: config.negativePrompt,
      mode: config.mode,
      params: { ...config.params },
    });
  },
}));
