import { create } from 'zustand';
import type { Model3DGenerationParams } from '@lofiaistudio/shared';
import { DEFAULT_3D_PARAMS } from '@lofiaistudio/shared';
import {
  createGalleryDisplaySlice,
  createSavedConfigsSlice,
  createStarredSlice,
  STORAGE_KEYS,
  type GalleryDisplaySlice,
  type SavedConfigsSlice,
  type StarredSlice,
} from './shared';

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

  // Generated models
  models: GeneratedModel3D[];
  addModels: (models: GeneratedModel3D[]) => void;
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

  // Generated models
  models: [],
  addModels: (newModels) => set((state) => ({
    models: [...newModels, ...state.models]
  })),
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
