import { create } from 'zustand';
import type { VideoGenerationParams } from '@lofiaistudio/shared';
import { DEFAULT_VIDEO_PARAMS } from '@lofiaistudio/shared';
import { writeJsonStorage } from '@/lib/storage';
import {
  fetchComfyWorkflows,
  type ComfyWorkflowInfo,
} from '@/lib/services/videoService';
import {
  createCappedHistorySlice,
  createGalleryDisplaySlice,
  createPromptTemplatesSlice,
  createSavedConfigsSlice,
  createSortFilterSlice,
  createStarredSlice,
  createTaggingSlice,
  reviveDateFields,
  STORAGE_KEYS,
  type CappedHistorySlice,
  type GalleryDisplaySlice,
  type PromptTemplatesSlice,
  type SavedConfigsSlice,
  type SortFilterSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';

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

/** localStorage key for the selected ComfyUI workflow. */
const WORKFLOW_STORAGE_KEY = 'lofiaistudio.video.workflowId';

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

export type VideoResult = { type: 'video'; data: GeneratedVideo };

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

export type VideoSortOption =
  | 'newest'
  | 'oldest'
  | 'duration-asc'
  | 'duration-desc'
  | 'frames-asc'
  | 'frames-desc';

/** @legacy alias kept for existing panel imports */
export type SortOption = VideoSortOption;

/** @legacy alias re-exported from shared */
export type Density = 'compact' | 'comfortable' | 'spacious';

interface VideoState
  extends GalleryDisplaySlice<'grid' | 'list'>,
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
  setParams: (params: Partial<VideoGenerationParams>) => void;
  isGenerating: boolean;
  setIsGenerating: (generating: boolean) => void;

  // Reference image (present → image-to-video; absent → text-to-video)
  referenceImage: string | null;
  setReferenceImage: (image: string | null) => void;
  referenceImageFile: File | null;
  setReferenceImageFile: (file: File | null) => void;

  // Current results
  videos: GeneratedVideo[];
  addVideo: (video: GeneratedVideo) => void;
  /**
   * Registers an external video file (e.g. opened from the Storage panel) as a
   * history entry so it can be inspected. Re-opening the same URL focuses the
   * existing entry instead of duplicating it.
   */
  addExternalVideo: (url: string, name: string) => void;
  clearVideos: () => void;
  selectedVideo: GeneratedVideo | null;
  setSelectedVideo: (video: GeneratedVideo | null) => void;

  // Workflow integration (ComfyUI library — mirrors the image/3D panels)
  /** Saved workflows (Studio-managed + ComfyUI-native). */
  workflows: ComfyWorkflowInfo[];
  workflowsLoading: boolean;
  workflowsError: string | null;
  fetchWorkflows: () => Promise<void>;
  /** The workflow to execute (empty = runtime's built-in Wan template). */
  selectedWorkflowId: string;
  setSelectedWorkflowId: (id: string) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string | undefined,
    params: VideoGenerationParams,
    modelId: string,
    mode?: VideoMode,
    description?: string
  ) => void;
  loadConfigIntoGenerator: (config: SavedVideoConfig) => void;

  // Prompt templates (legacy positional API)
  addPromptTemplate: (name: string, prompt: string, negativePrompt?: string) => void;

  // Selected result for detail
  selectedResult: VideoResult | null;
  setSelectedResult: (result: VideoResult | null) => void;

  // Playback (panel-wide, one video at a time)
  currentlyPlaying: string | null;
  setCurrentlyPlaying: (id: string | null) => void;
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
  setParams: (newParams) => set((state) => ({ params: { ...state.params, ...newParams } })),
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
    const history = [video, ...get().history].slice(0, VIDEO_HISTORY_LIMIT);
    writeJsonStorage(STORAGE_KEYS.video.history, history);
    set({
      videos: [video, ...get().videos],
      history,
      selectedVideo: video,
      selectedResult: { type: 'video', data: video },
    });
  },
  addExternalVideo: (url, name) => {
    const existing = [...get().videos, ...get().history].find((video) => video.url === url);
    if (existing) {
      set({
        selectedVideo: existing,
        selectedResult: { type: 'video', data: existing },
      });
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
      selectedResult: { type: 'video', data: entry },
    });
  },
  clearVideos: () => set({ videos: [], selectedVideo: null }),
  selectedVideo: null,
  setSelectedVideo: (selectedVideo) => set({ selectedVideo }),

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

  // Shared slices: display, sort/filter, starring, tagging, history, templates, configs
  ...createGalleryDisplaySlice<VideoState, 'grid' | 'list'>({ defaultViewMode: 'grid' })(set, get, api),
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
      negativePrompt,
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
    get().addTemplate({ name, prompt, negativePrompt });
  },

  // Selected result for detail
  selectedResult: null,
  setSelectedResult: (selectedResult) => set({ selectedResult }),

  // Playback
  currentlyPlaying: null,
  setCurrentlyPlaying: (currentlyPlaying) => set({ currentlyPlaying }),
}));
