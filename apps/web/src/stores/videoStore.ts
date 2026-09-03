import { create } from 'zustand';
import type { VideoGenerationParams } from '@lofiaistudio/shared';
import { DEFAULT_VIDEO_PARAMS } from '@lofiaistudio/shared';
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

export type VideoResult = { type: 'video'; data: GeneratedVideo };

export interface SavedVideoConfig {
  id: string;
  name: string;
  prompt: string;
  negativePrompt?: string;
  params: VideoGenerationParams;
  modelId: string;
  createdAt: string;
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

  // Current results
  videos: GeneratedVideo[];
  addVideo: (video: GeneratedVideo) => void;
  clearVideos: () => void;
  selectedVideo: GeneratedVideo | null;
  setSelectedVideo: (video: GeneratedVideo | null) => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    prompt: string,
    negativePrompt: string | undefined,
    params: VideoGenerationParams,
    modelId: string
  ) => void;
  loadConfigIntoGenerator: (config: SavedVideoConfig) => void;

  // Prompt templates (legacy positional API)
  addPromptTemplate: (name: string, prompt: string, negativePrompt?: string) => void;

  // Lightbox
  lightboxZoom: number;
  setLightboxZoom: (zoom: number) => void;
  lightboxPan: { x: number; y: number };
  setLightboxPan: (pan: { x: number; y: number }) => void;
  isPanning: boolean;
  setIsPanning: (panning: boolean) => void;
  panStart: { x: number; y: number };
  setPanStart: (start: { x: number; y: number }) => void;

  // Selected result for detail
  selectedResult: VideoResult | null;
  setSelectedResult: (result: VideoResult | null) => void;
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

  // Current results
  videos: [],
  addVideo: (video) =>
    set((state) => ({
      videos: [video, ...state.videos],
      selectedVideo: state.selectedVideo ?? video,
    })),
  clearVideos: () => set({ videos: [], selectedVideo: null }),
  selectedVideo: null,
  setSelectedVideo: (selectedVideo) => set({ selectedVideo }),

  // Shared slices: display, sort/filter, starring, tagging, history, templates, configs
  ...createGalleryDisplaySlice<VideoState, 'grid' | 'list'>({ defaultViewMode: 'grid' })(set, get, api),
  ...createSortFilterSlice<VideoState, VideoSortOption>({ defaultSort: 'newest' })(set, get, api),
  ...createStarredSlice<VideoState>({ storageKey: STORAGE_KEYS.video.starredIds })(set, get, api),
  ...createTaggingSlice<VideoState>({ storageKey: STORAGE_KEYS.video.tags })(set, get, api),
  ...createCappedHistorySlice<VideoState, GeneratedVideo>({
    storageKey: STORAGE_KEYS.video.history,
    limit: 200,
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
  saveConfig: (name, prompt, negativePrompt, params, modelId) => {
    get().addSavedConfig({ name, prompt, negativePrompt, params: { ...params }, modelId });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      prompt: config.prompt,
      negativePrompt: config.negativePrompt || '',
      params: { ...config.params },
    });
  },
  addPromptTemplate: (name, prompt, negativePrompt) => {
    get().addTemplate({ name, prompt, negativePrompt });
  },

  // Lightbox
  lightboxZoom: 1,
  setLightboxZoom: (lightboxZoom) => set({ lightboxZoom }),
  lightboxPan: { x: 0, y: 0 },
  setLightboxPan: (lightboxPan) => set({ lightboxPan }),
  isPanning: false,
  setIsPanning: (isPanning) => set({ isPanning }),
  panStart: { x: 0, y: 0 },
  setPanStart: (panStart) => set({ panStart }),

  // Selected result for detail
  selectedResult: null,
  setSelectedResult: (selectedResult) => set({ selectedResult }),
}));
