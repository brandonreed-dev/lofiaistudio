import { create } from 'zustand';
import type { ImageGenerationParams } from '@lofiaistudio/shared';
import { DEFAULT_IMAGE_PARAMS } from '@lofiaistudio/shared';
import {
  fetchComfyWorkflows,
  type ComfyWorkflowInfo,
} from '@/lib/services/imageService';
import {
  createGalleryDisplaySlice,
  createPromptTemplatesSlice,
  createSavedConfigsSlice,
  createSortFilterSlice,
  createStarredSlice,
  createTaggingSlice,
  STORAGE_KEYS,
  type GalleryDisplaySlice,
  type PromptTemplatesSlice,
  type SavedConfigsSlice,
  type SortFilterSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';

/** localStorage key for the selected ComfyUI workflow. */
const WORKFLOW_STORAGE_KEY = 'lofiaistudio.image.workflowId';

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

export interface GeneratedImage {
  id: string;
  url: string;
  prompt: string;
  negativePrompt?: string;
  params: ImageGenerationParams;
  modelId: string;
  timestamp: Date;
  seed?: number;
}

export interface SavedImageConfig {
  id: string;
  name: string;
  prompt: string;
  negativePrompt: string;
  mode: 'text-to-image' | 'image-to-image';
  params: ImageGenerationParams;
  createdAt: string;
}

export interface PromptTemplate {
  id: string;
  name: string;
  prompt: string;
  negativePrompt?: string;
  createdAt: string;
}

export interface AspectRatioPreset {
  label: string;
  width: number;
  height: number;
}

export const ASPECT_RATIO_PRESETS: AspectRatioPreset[] = [
  { label: '1:1', width: 1024, height: 1024 },
  { label: '16:9', width: 1344, height: 768 },
  { label: '9:16', width: 768, height: 1344 },
  { label: '4:3', width: 1152, height: 896 },
  { label: '3:2', width: 1216, height: 832 },
  { label: '21:9', width: 1536, height: 640 },
];

export interface PresetConfig {
  id: string;
  name: string;
  label: string;
  params: Partial<ImageGenerationParams>;
}

export const PRESET_CONFIGS: PresetConfig[] = [
  { id: 'sdxl-quality', name: 'SDXL Quality', label: 'Quality', params: { steps: 28, cfgScale: 7.5, sampler: 'dpmpp_2m', scheduler: 'karras', batchSize: 1 } },
  { id: 'fast-draft', name: 'Fast Draft', label: 'Fast', params: { steps: 12, cfgScale: 6, sampler: 'euler', scheduler: 'normal', batchSize: 1 } },
  { id: 'anime-style', name: 'Anime Style', label: 'Anime', params: { steps: 22, cfgScale: 7, sampler: 'dpmpp_2m_sde', scheduler: 'karras', batchSize: 1 } },
];

export type ImageSortOption =
  | 'newest'
  | 'oldest'
  | 'seed-asc'
  | 'seed-desc'
  | 'resolution-asc'
  | 'resolution-desc'
  | 'steps-asc'
  | 'steps-desc';

/** @legacy alias kept for existing panel imports */
export type SortOption = ImageSortOption;

/** @legacy alias re-exported from shared */
export type Density = 'compact' | 'comfortable' | 'spacious';

interface ImageState
  extends GalleryDisplaySlice<'grid' | 'single'>,
    SortFilterSlice<ImageSortOption>,
    StarredSlice,
    TaggingSlice,
    PromptTemplatesSlice<PromptTemplate>,
    SavedConfigsSlice<SavedImageConfig> {
  // Parameters
  params: ImageGenerationParams;
  setParams: (params: Partial<ImageGenerationParams>) => void;

  // Prompts
  prompt: string;
  setPrompt: (prompt: string) => void;
  negativePrompt: string;
  setNegativePrompt: (prompt: string) => void;

  // Mode
  mode: 'text-to-image' | 'image-to-image';
  setMode: (mode: 'text-to-image' | 'image-to-image') => void;

  // Reference image for img2img
  referenceImage: string | null;
  setReferenceImage: (image: string | null) => void;
  referenceImageFile: File | null;
  setReferenceImageFile: (file: File | null) => void;

  // Generation state
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;

  // Generated images
  images: GeneratedImage[];
  addImages: (images: GeneratedImage[]) => void;
  /**
   * Registers an external image file (e.g. opened from the Storage panel)
   * as a history entry so it can be inspected. Re-opening the same URL
   * focuses the existing entry instead of duplicating it.
   */
  addExternalImage: (url: string, name: string) => void;
  clearImages: () => void;

  // Selected image for viewing
  selectedImage: GeneratedImage | null;
  setSelectedImage: (image: GeneratedImage | null) => void;

  // Selected history image (detail sidebar in the History tab)
  selectedHistoryImage: GeneratedImage | null;
  setSelectedHistoryImage: (image: GeneratedImage | null) => void;

  // Legacy public alias over the shared templates slice
  addPromptTemplate: (template: Omit<PromptTemplate, 'id' | 'createdAt'>) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string,
    mode: 'text-to-image' | 'image-to-image',
    params: ImageGenerationParams
  ) => void;
  loadConfigIntoGenerator: (config: SavedImageConfig) => void;

  // Workflow integration (ComfyUI library — mirrors the 3D panel)
  /** Saved workflows (Studio-managed + ComfyUI-native). */
  workflows: ComfyWorkflowInfo[];
  workflowsLoading: boolean;
  workflowsError: string | null;
  fetchWorkflows: () => Promise<void>;
  /** The workflow to execute (empty = runtime's built-in template). */
  selectedWorkflowId: string;
  setSelectedWorkflowId: (id: string) => void;
  /** @deprecated Orchestration-workflow path; ComfyUI uses `selectedWorkflowId`. */
  workflowOverrides: Record<string, unknown>;
  setWorkflowOverrides: (overrides: Record<string, unknown>) => void;
  resetWorkflowOverrides: () => void;
  workflowPresets: { id: string; name: string; workflowId: string; params: Partial<ImageGenerationParams>; overrides: Record<string, unknown> }[];
  addWorkflowPreset: (preset: { name: string; workflowId: string; params: Partial<ImageGenerationParams>; overrides: Record<string, unknown> }) => void;
  deleteWorkflowPreset: (id: string) => void;
}

export const useImageStore = create<ImageState>()((set, get, api) => ({
  // Parameters
  params: DEFAULT_IMAGE_PARAMS,
  setParams: (newParams) => set((state) => ({
    params: { ...state.params, ...newParams }
  })),

  // Prompts
  prompt: '',
  setPrompt: (prompt) => set({ prompt }),
  negativePrompt: '',
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),

  // Mode
  mode: 'text-to-image',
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

  // Generated images
  images: [],
  addImages: (newImages) => set((state) => ({
    images: [...newImages, ...state.images]
  })),
  addExternalImage: (url, name) => set((state) => {
    const existing = state.images.find((m) => m.url === url);
    if (existing) return { selectedImage: existing, selectedHistoryImage: existing };
    const entry: GeneratedImage = {
      id: `storage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      url,
      prompt: name,
      params: {},
      modelId: 'storage',
      timestamp: new Date(),
    };
    return {
      images: [entry, ...state.images],
      selectedImage: entry,
      selectedHistoryImage: entry,
    };
  }),
  clearImages: () => set({ images: [], selectedImage: null }),

  // Selected image
  selectedImage: null,
  setSelectedImage: (selectedImage) => set({ selectedImage }),

  // Selected history image (detail sidebar in the History tab)
  selectedHistoryImage: null,
  setSelectedHistoryImage: (selectedHistoryImage) => set({ selectedHistoryImage }),

  // Shared slices: gallery display, sort/filter, starring, tagging, templates, saved configs
  ...createGalleryDisplaySlice<ImageState, 'grid' | 'single'>({ defaultViewMode: 'grid' })(set, get, api),
  ...createSortFilterSlice<ImageState, ImageSortOption>({ defaultSort: 'newest' })(set, get, api),
  ...createStarredSlice<ImageState>({ storageKey: STORAGE_KEYS.image.starredIds })(set, get, api),
  ...createTaggingSlice<ImageState>({
    storageKey: STORAGE_KEYS.image.tags,
    normalize: (tag) => tag.trim().toLowerCase(),
  })(set, get, api),
  ...createPromptTemplatesSlice<ImageState, PromptTemplate>({
    storageKey: STORAGE_KEYS.image.promptTemplates,
  })(set, get, api),
  ...createSavedConfigsSlice<ImageState, SavedImageConfig>({
    storageKey: STORAGE_KEYS.image.savedConfigs,
  })(set, get, api),

  // Legacy public aliases over the shared slices
  addPromptTemplate: (template) => {
    get().addTemplate(template);
  },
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
    // Restore the ComfyUI workflow the config was generated with, if any.
    if (config.params.workflowId) get().setSelectedWorkflowId(config.params.workflowId);
  },

  // Workflow integration (legacy orchestration path — deprecated)
  workflowOverrides: {},
  setWorkflowOverrides: (workflowOverrides) => set({ workflowOverrides }),
  resetWorkflowOverrides: () => set({ workflowOverrides: {} }),
  workflowPresets: [],
  addWorkflowPreset: (preset) => {
    const newPreset = { ...preset, id: crypto.randomUUID() };
    set((state) => ({ workflowPresets: [...state.workflowPresets, newPreset] }));
  },
  deleteWorkflowPreset: (id) => {
    set((state) => ({ workflowPresets: state.workflowPresets.filter((p) => p.id !== id) }));
  },
}));
