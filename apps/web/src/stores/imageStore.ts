import { create } from 'zustand';
import type { ImageGenerationParams, Patch } from '@lofiaistudio/shared';
import { applyPatch, DEFAULT_IMAGE_PARAMS } from '@lofiaistudio/shared';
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

export interface GeneratedImage {
  id: string;
  url: string;
  prompt: string;
  negativePrompt?: string;
  params: ImageGenerationParams;
  modelId: string;
  timestamp: Date;
  seed?: number;
  /**
   * Whether the run that produced this image used a reference image. `undefined`
   * means "unknown" (an image opened from Storage), which is different from
   * `false` — the lightbox reports the mode from this rather than guessing from
   * a parameter that has a default.
   */
  usedReference?: boolean;
  /**
   * The project this image was produced in — stamped when the run finished, from the Studio-wide scope
   * (`projectIdForCreate()`), so a gallery can be narrowed by what produced it.
   *
   * `undefined` means it predates scoping (or was opened from Storage rather than generated), and
   * resolves to `Internal` at read time — which is what the panel's picker filters by. Never rewritten
   * afterwards: an image belongs to the project that made it.
   */
  projectId?: string;
}

export interface SavedImageConfig {
  id: string;
  name: string;
  description?: string;
  prompt: string;
  negativePrompt: string;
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

export interface PresetConfig {
  id: string;
  name: string;
  label: string;
  params: Partial<ImageGenerationParams>;
}

export const PRESET_CONFIGS: PresetConfig[] = [
  {
    id: 'sdxl-quality',
    name: 'SDXL Quality',
    label: 'Quality',
    params: { steps: 28, cfgScale: 7.5, sampler: 'dpmpp_2m', scheduler: 'karras', batchSize: 1 },
  },
  {
    id: 'fast-draft',
    name: 'Fast Draft',
    label: 'Fast',
    params: { steps: 12, cfgScale: 6, sampler: 'euler', scheduler: 'normal', batchSize: 1 },
  },
  {
    id: 'anime-style',
    name: 'Anime Style',
    label: 'Anime',
    params: { steps: 22, cfgScale: 7, sampler: 'dpmpp_2m_sde', scheduler: 'karras', batchSize: 1 },
  },
];

export type ImageSortOption =
  'newest' | 'oldest' | 'seed-asc' | 'seed-desc' | 'resolution-asc' | 'resolution-desc' | 'steps-asc' | 'steps-desc';

interface ImageState
  extends
    ComfyWorkflowSlice,
    SortFilterSlice<ImageSortOption>,
    StarredSlice,
    TaggingSlice,
    PromptTemplatesSlice<PromptTemplate>,
    SavedConfigsSlice<SavedImageConfig> {
  // Parameters
  params: ImageGenerationParams;
  setParams: (params: Patch<ImageGenerationParams>) => void;

  // Prompts
  prompt: string;
  setPrompt: (prompt: string) => void;
  negativePrompt: string;
  setNegativePrompt: (prompt: string) => void;

  // Reference image (present → image-to-image; absent → text-to-image)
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
  /** Drops one image from the history (the lightbox's Delete). */
  removeImage: (id: string) => void;
  clearImages: () => void;

  /**
   * The image the lightbox is showing. Both the generator's tiles and the
   * history grid open it, and `null` means the lightbox is closed.
   */
  selectedImage: GeneratedImage | null;
  setSelectedImage: (image: GeneratedImage | null) => void;

  // Legacy public alias over the shared templates slice
  addPromptTemplate: (template: Omit<PromptTemplate, 'id' | 'createdAt'>) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string,
    params: ImageGenerationParams,
    description?: string,
  ) => void;
  loadConfigIntoGenerator: (config: SavedImageConfig) => void;

  /** @deprecated Orchestration-workflow path; ComfyUI uses `selectedWorkflowId`. */
  workflowOverrides: Record<string, unknown>;
  setWorkflowOverrides: (overrides: Record<string, unknown>) => void;
  resetWorkflowOverrides: () => void;
  workflowPresets: {
    id: string;
    name: string;
    workflowId: string;
    params: Partial<ImageGenerationParams>;
    overrides: Record<string, unknown>;
  }[];
  addWorkflowPreset: (preset: {
    name: string;
    workflowId: string;
    params: Partial<ImageGenerationParams>;
    overrides: Record<string, unknown>;
  }) => void;
  deleteWorkflowPreset: (id: string) => void;
}

export const useImageStore = create<ImageState>()((set, get, api) => ({
  // Parameters
  params: DEFAULT_IMAGE_PARAMS,
  setParams: (newParams) =>
    set((state) => ({
      params: applyPatch(state.params, newParams),
    })),

  // Prompts
  prompt: '',
  setPrompt: (prompt) => set({ prompt }),
  negativePrompt: '',
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),

  // Reference image
  referenceImage: null,
  setReferenceImage: (referenceImage) => set({ referenceImage }),
  referenceImageFile: null,
  setReferenceImageFile: (referenceImageFile) => set({ referenceImageFile }),

  // Generation state
  isGenerating: false,
  setIsGenerating: (isGenerating) => set({ isGenerating }),

  // Generated images
  images: [],
  addImages: (newImages) =>
    set((state) => ({
      // Stamped here, at the one place a generated image enters history, so every caller — the panel,
      // a batch run, a restored queue — attributes it the same way. An entry that already carries a
      // project (re-imported history) keeps it.
      images: [
        ...newImages.map((image) => (image.projectId ? image : { ...image, projectId: projectIdForCreate() })),
        ...state.images,
      ],
    })),
  addExternalImage: (url, name) =>
    set((state) => {
      const existing = state.images.find((m) => m.url === url);
      if (existing) return { selectedImage: existing };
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
      };
    }),
  removeImage: (id) =>
    set((state) => ({
      images: state.images.filter((image) => image.id !== id),
      // The lightbox must not keep showing an image that no longer exists.
      selectedImage: state.selectedImage?.id === id ? null : state.selectedImage,
    })),
  clearImages: () => set({ images: [], selectedImage: null }),

  // Selected image (the lightbox target)
  selectedImage: null,
  setSelectedImage: (selectedImage) => set({ selectedImage }),

  // Shared slices: sort/filter, starring, tagging, templates, saved configs
  ...createComfyWorkflowSlice<ImageState>('image')(set, get, api),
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
  saveConfig: (name, prompt, negativePrompt, params, description) => {
    get().addSavedConfig({
      name,
      prompt,
      negativePrompt,
      params: { ...params },
      ...(description ? { description } : {}),
    });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      prompt: config.prompt,
      negativePrompt: config.negativePrompt,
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
