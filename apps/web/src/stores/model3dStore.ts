import { create } from 'zustand';
import type { Model3DFormat, Model3DGenerationParams, Patch } from '@lofiaistudio/shared';
import { applyPatch, DEFAULT_3D_PARAMS } from '@lofiaistudio/shared';
import {
  createComfyWorkflowSlice,
  createPromptTemplatesSlice,
  createSavedConfigsSlice,
  createSortFilterSlice,
  createStarredSlice,
  createTaggingSlice,
  STORAGE_KEYS,
  type ComfyWorkflowSlice,
  type PromptTemplatesSlice,
  type SavedConfigsSlice,
  type SortFilterSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';
import { projectIdForCreate } from './projectScopeStore';

/**
 * Best-effort output format from a filename, used when a 3D file arrives from
 * outside the generator (e.g. opened from the Storage panel). The viewer keys
 * off `params.format`, so an unknown extension falls back to the glb default.
 */
function formatFromFilename(name: string): Model3DFormat {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'gltf') return 'glb'; // model-viewer renders both; glb is closest
  if (ext === 'obj' || ext === 'ply' || ext === 'stl' || ext === 'splat') return ext;
  return 'glb';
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
  /**
   * Whether this run attached a reference image. Recorded at generation time so
   * the details panel reads what actually happened rather than inferring it from
   * whatever is in the composer now (mirrors `GeneratedVideo.usedReference` and
   * `GeneratedImage.usedReference`). Absent on models stored before image-to-3D
   * existed.
   */
  usedReference?: boolean;
  /** The project this model was produced in — stamped at generation time (see `GeneratedImage.projectId`). */
  projectId?: string;
}

/**
 * Text-to-3D vs image-to-3D. The flow is *derived* from the reference image
 * (mirrors the image and video panels): a reference image means image-to-3D, so
 * there is no independent mode state to keep in sync.
 */
export type Model3DMode = 'text-to-3d' | 'image-to-3d';

export function model3dModeFor(referenceImage: string | null): Model3DMode {
  return referenceImage ? 'image-to-3d' : 'text-to-3d';
}

export interface SavedModel3DConfig {
  id: string;
  name: string;
  prompt: string;
  negativePrompt: string;
  params: Model3DGenerationParams;
  createdAt: string;
  /** Informational only — the flow is derived from the reference image. */
  mode?: Model3DMode;
  /** The model the template was saved with, so "Use" restores provider + model. */
  modelId?: string;
  description?: string;
}

export interface Model3DPromptTemplate {
  id: string;
  name: string;
  prompt: string;
  negativePrompt?: string;
  createdAt: string;
}

export interface Model3DPresetConfig {
  id: string;
  name: string;
  label: string;
  params: Partial<Model3DGenerationParams>;
}

export type Model3DSortOption = 'newest' | 'oldest' | 'steps-desc' | 'steps-asc';

export const MODEL3D_PRESET_CONFIGS: Model3DPresetConfig[] = [
  {
    id: 'quality',
    name: 'High Quality',
    label: 'Quality',
    params: { steps: 40, cfgScale: 8, textureResolution: 2048, octreeResolution: 384 },
  },
  {
    id: 'fast',
    name: 'Fast Draft',
    label: 'Fast',
    params: { steps: 15, cfgScale: 6, textureResolution: 512, octreeResolution: 128 },
  },
  {
    id: 'balanced',
    name: 'Balanced',
    label: 'Balanced',
    params: { steps: 25, cfgScale: 7.5, textureResolution: 1024, octreeResolution: 256 },
  },
];

interface Model3DState
  extends
    ComfyWorkflowSlice,
    SortFilterSlice<Model3DSortOption>,
    StarredSlice,
    TaggingSlice,
    PromptTemplatesSlice<Model3DPromptTemplate>,
    SavedConfigsSlice<SavedModel3DConfig> {
  // Parameters
  params: Model3DGenerationParams;
  setParams: (params: Patch<Model3DGenerationParams>) => void;

  // Prompts
  prompt: string;
  setPrompt: (prompt: string) => void;
  negativePrompt: string;
  setNegativePrompt: (prompt: string) => void;

  // Reference image for image-to-3d (present → image-to-3d)
  referenceImage: string | null;
  setReferenceImage: (image: string | null) => void;
  referenceImageFile: File | null;
  setReferenceImageFile: (file: File | null) => void;

  // Generation state
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;

  // Generated models (the session's results; the History tab reads this list)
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

  /**
   * Snapshot thumbnails, keyed by model id — captured from the viewport with
   * `model-viewer`'s `toDataURL()` once a model has actually rendered, so a tile
   * shows what the model looks like instead of a synthetic placeholder. Kept in
   * memory only: the models list is session state, so there is no storage quota
   * to fill with base64 images.
   */
  thumbnails: Record<string, string>;
  setThumbnail: (id: string, dataUrl: string) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string,
    mode: Model3DMode,
    params: Model3DGenerationParams,
    modelId?: string,
    description?: string,
  ) => void;
  loadConfigIntoGenerator: (config: SavedModel3DConfig) => void;
}

export const useModel3DStore = create<Model3DState>()((set, get, api) => ({
  // Parameters
  params: { ...DEFAULT_3D_PARAMS },
  setParams: (newParams) =>
    set((state) => ({
      params: applyPatch(state.params, newParams),
    })),

  // Prompts
  prompt: '',
  setPrompt: (prompt) => set({ prompt }),
  negativePrompt: '',
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),

  // Mode is derived from the reference image — see `model3dModeFor`.
  referenceImage: null,
  setReferenceImage: (referenceImage) => set({ referenceImage }),
  referenceImageFile: null,
  setReferenceImageFile: (referenceImageFile) => set({ referenceImageFile }),

  // Generation state
  isGenerating: false,
  setIsGenerating: (isGenerating) => set({ isGenerating }),

  // Generated models
  models: [],
  addModels: (newModels) =>
    set((state) => ({
      // Stamped here, at the one entry point (see `GeneratedImage.projectId`).
      models: [
        ...newModels.map((model) => (model.projectId ? model : { ...model, projectId: projectIdForCreate() })),
        ...state.models,
      ],
    })),
  addExternalModel: (url, name) =>
    set((state) => {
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
  removeModel: (id) =>
    set((state) => {
      // The snapshot belongs to the entry it was captured from.
      const { [id]: _removed, ...thumbnails } = state.thumbnails;
      return {
        models: state.models.filter((m) => m.id !== id),
        selectedModel: state.selectedModel?.id === id ? null : state.selectedModel,
        thumbnails,
      };
    }),
  clearModels: () => set({ models: [], selectedModel: null, thumbnails: {} }),

  // Selected model
  selectedModel: null,
  setSelectedModel: (selectedModel) => set({ selectedModel }),

  // Snapshot thumbnails
  thumbnails: {},
  setThumbnail: (id, dataUrl) => set((state) => ({ thumbnails: { ...state.thumbnails, [id]: dataUrl } })),

  // Shared slices: sort/filter, starring, tagging, prompt templates, saved configs
  ...createComfyWorkflowSlice<Model3DState>('3d')(set, get, api),
  ...createSortFilterSlice<Model3DState, Model3DSortOption>({ defaultSort: 'newest' })(set, get, api),
  ...createStarredSlice<Model3DState>({ storageKey: STORAGE_KEYS.model3d.starredIds })(set, get, api),
  ...createTaggingSlice<Model3DState>({ storageKey: STORAGE_KEYS.model3d.tags })(set, get, api),
  ...createPromptTemplatesSlice<Model3DState, Model3DPromptTemplate>({
    storageKey: STORAGE_KEYS.model3d.promptTemplates,
    prepend: true,
  })(set, get, api),
  ...createSavedConfigsSlice<Model3DState, SavedModel3DConfig>({
    storageKey: STORAGE_KEYS.model3d.savedConfigs,
    prepend: true,
  })(set, get, api),

  // Legacy public alias over the shared configs slice
  saveConfig: (name, prompt, negativePrompt, mode, params, modelId, description) => {
    get().addSavedConfig({
      name,
      prompt,
      negativePrompt,
      params: { ...params },
      mode,
      ...(modelId ? { modelId } : {}),
      ...(description ? { description } : {}),
    });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      prompt: config.prompt,
      negativePrompt: config.negativePrompt,
      params: { ...config.params },
    });
    // Restore the ComfyUI workflow the config was saved with, if any.
    if (config.params.workflowId) get().setSelectedWorkflowId(config.params.workflowId);
  },
}));
