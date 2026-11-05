import { create } from 'zustand';
import type { Patch, VideoGenerationParams } from '@lofiaistudio/shared';
import { applyPatch, DEFAULT_VIDEO_PARAMS } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { writeJsonStorage } from '@/lib/storage';
import {
  createCappedHistorySlice,
  createComfyWorkflowSlice,
  createPromptTemplatesSlice,
  createSavedConfigsSlice,
  createSortFilterSlice,
  createStarredSlice,
  createTaggingSlice,
  reviveDateFields,
  STORAGE_KEYS,
  type CappedHistorySlice,
  type ComfyWorkflowSlice,
  type PromptTemplatesSlice,
  type SavedConfigsSlice,
  type SortFilterSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';
import { projectIdForCreate } from './projectScopeStore';

export interface GeneratedVideo {
  id: string;
  url: string;
  prompt: string;
  negativePrompt?: string;
  params: VideoGenerationParams;
  modelId: string;
  timestamp: Date;
  duration: number;
  frames: number;
  /**
   * Whether this run attached a start frame. Recorded at generation time so the
   * lightbox's Mode row reads what actually happened rather than inferring it
   * from whatever is in the composer now (mirrors `GeneratedImage.usedReference`).
   * Absent on clips stored before image-to-video existed.
   */
  usedReference?: boolean;
  /** The project this clip was produced in — stamped at generation time (see `GeneratedImage.projectId`). */
  projectId?: string;
}

/** Text-to-video vs image-to-video. */
export type VideoMode = 'text-to-video' | 'image-to-video';

/**
 * The generation flow is derived from the reference image (mirrors the image
 * panel): a reference image means image-to-video, otherwise text-to-video.
 * There is no independent mode state to keep in sync.
 */
export function videoModeFor(referenceImage: string | null): VideoMode {
  return referenceImage ? 'image-to-video' : 'text-to-video';
}

/** Persisted history cap — shared by `addVideo` and the external-file handoff. */
const VIDEO_HISTORY_LIMIT = 200;

export interface SavedVideoConfig {
  id: string;
  name: string;
  description?: string;
  prompt: string;
  negativePrompt?: string;
  params: VideoGenerationParams;
  modelId: string;
  createdAt: string;
  /** Absent on configs saved before image-to-video existed. */
  mode?: VideoMode;
}

export interface VideoPromptTemplate {
  id: string;
  name: string;
  prompt: string;
  negativePrompt?: string;
  createdAt: string;
}

export type VideoSortOption = 'newest' | 'oldest' | 'duration-asc' | 'duration-desc' | 'frames-asc' | 'frames-desc';

interface VideoState
  extends
    ComfyWorkflowSlice,
    SortFilterSlice<VideoSortOption>,
    StarredSlice,
    TaggingSlice,
    CappedHistorySlice<GeneratedVideo>,
    PromptTemplatesSlice<VideoPromptTemplate>,
    SavedConfigsSlice<SavedVideoConfig> {
  // Input state
  prompt: string;
  setPrompt: (prompt: string) => void;
  negativePrompt: string;
  setNegativePrompt: (prompt: string) => void;
  params: VideoGenerationParams;
  setParams: (params: Patch<VideoGenerationParams>) => void;
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;

  // Reference image (present → image-to-video; absent → text-to-video)
  referenceImage: string | null;
  setReferenceImage: (image: string | null) => void;
  referenceImageFile: File | null;
  setReferenceImageFile: (file: File | null) => void;

  // Current results
  videos: GeneratedVideo[];
  /**
   * Registers a freshly generated clip. It is *not* selected: the new tile
   * appears at the front of the grid, which is where the user is looking, and
   * the lightbox stays shut until they click one.
   */
  addVideo: (video: GeneratedVideo) => void;
  /**
   * Registers an external video file (e.g. opened from the Storage panel) as a
   * history entry so it can be inspected, and selects it so the lightbox opens.
   * Re-opening the same URL focuses the existing entry instead of duplicating it.
   */
  addExternalVideo: (url: string, name: string) => void;
  /**
   * Drops a clip from the session's results *and* from the persisted history —
   * a clip generated this session lives in both, and a delete that only touched
   * one would leave it visible in the other grid. Closes the lightbox if it was
   * showing the clip.
   */
  removeVideo: (id: string) => void;
  clearVideos: () => void;

  /**
   * The clip the lightbox is showing. Both the generator's grid and the history
   * grid open it, and `null` means the lightbox is closed.
   */
  selectedVideo: GeneratedVideo | null;
  setSelectedVideo: (video: GeneratedVideo | null) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string | undefined,
    params: VideoGenerationParams,
    modelId: string,
    mode?: VideoMode,
    description?: string,
  ) => void;
  loadConfigIntoGenerator: (config: SavedVideoConfig) => void;

  // Prompt templates (legacy positional API)
  addPromptTemplate: (name: string, prompt: string, negativePrompt?: string) => void;
}

function reviveVideo(raw: GeneratedVideo): GeneratedVideo {
  return reviveDateFields(raw, ['timestamp']);
}

export const useVideoStore = create<VideoState>()((set, get, api) => ({
  // Input state
  prompt: '',
  setPrompt: (prompt) => set({ prompt }),
  negativePrompt: '',
  setNegativePrompt: (negativePrompt) => set({ negativePrompt }),
  params: DEFAULT_VIDEO_PARAMS,
  setParams: (newParams) => set((state) => ({ params: applyPatch(state.params, newParams) })),
  isGenerating: false,
  setIsGenerating: (isGenerating) => set({ isGenerating }),

  // Reference image (present → image-to-video; absent → text-to-video)
  referenceImage: null,
  setReferenceImage: (referenceImage) => set({ referenceImage }),
  referenceImageFile: null,
  setReferenceImageFile: (referenceImageFile) => set({ referenceImageFile }),

  // Current results
  videos: [],
  addVideo: (video) => {
    // Stamped at the one entry point, like `addImages`: the clip belongs to the project it was made in.
    const stamped = video.projectId ? video : { ...video, projectId: projectIdForCreate() };
    const history = [stamped, ...get().history].slice(0, VIDEO_HISTORY_LIMIT);
    writeJsonStorage(STORAGE_KEYS.video.history, history);
    set({
      videos: [stamped, ...get().videos],
      history,
    });
  },
  addExternalVideo: (url, name) => {
    const existing = [...get().videos, ...get().history].find((video) => video.url === url);
    if (existing) {
      set({ selectedVideo: existing });
      return;
    }
    const entry: GeneratedVideo = {
      id: `storage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      url,
      prompt: name,
      params: {},
      modelId: 'storage',
      timestamp: new Date(),
      duration: 0,
      frames: 0,
    };
    const history = [entry, ...get().history].slice(0, VIDEO_HISTORY_LIMIT);
    writeJsonStorage(STORAGE_KEYS.video.history, history);
    set({
      videos: [entry, ...get().videos],
      history,
      selectedVideo: entry,
    });
  },
  removeVideo: (id) => {
    get().removeFromHistory(id);
    set((state) => ({
      videos: state.videos.filter((video) => video.id !== id),
      selectedVideo: state.selectedVideo?.id === id ? null : state.selectedVideo,
    }));
  },
  clearVideos: () => set({ videos: [], selectedVideo: null }),
  selectedVideo: null,
  setSelectedVideo: (selectedVideo) => set({ selectedVideo }),

  // Shared slices: sort/filter, starring, tagging, history, templates, configs
  ...createComfyWorkflowSlice<VideoState>('video')(set, get, api),
  ...createSortFilterSlice<VideoState, VideoSortOption>({ defaultSort: 'newest' })(set, get, api),
  ...createStarredSlice<VideoState>({ storageKey: STORAGE_KEYS.video.starredIds })(set, get, api),
  ...createTaggingSlice<VideoState>({ storageKey: STORAGE_KEYS.video.tags })(set, get, api),
  ...createCappedHistorySlice<VideoState, GeneratedVideo>({
    storageKey: STORAGE_KEYS.video.history,
    limit: VIDEO_HISTORY_LIMIT,
    revive: reviveVideo,
  })(set, get, api),
  ...createPromptTemplatesSlice<VideoState, VideoPromptTemplate>({
    storageKey: STORAGE_KEYS.video.promptTemplates,
    prepend: true,
  })(set, get, api),
  ...createSavedConfigsSlice<VideoState, SavedVideoConfig>({
    storageKey: STORAGE_KEYS.video.savedConfigs,
    prepend: true,
  })(set, get, api),

  // Legacy public aliases over the shared slices
  saveConfig: (name, prompt, negativePrompt, params, modelId, mode, description) => {
    get().addSavedConfig({
      name,
      prompt,
      ...defined('negativePrompt', negativePrompt),
      params: { ...params },
      modelId,
      ...(mode ? { mode } : {}),
      ...(description ? { description } : {}),
    });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      prompt: config.prompt,
      negativePrompt: config.negativePrompt || '',
      params: { ...config.params },
    });
    // Restore the ComfyUI workflow the config was saved with, if any.
    if (config.params.workflowId) get().setSelectedWorkflowId(config.params.workflowId);
  },
  addPromptTemplate: (name, prompt, negativePrompt) => {
    get().addTemplate({ name, prompt, ...defined('negativePrompt', negativePrompt) });
  },
}));
