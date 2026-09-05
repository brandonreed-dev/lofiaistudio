import type {
  GeneratedVideo,
  SavedVideoConfig,
  VideoPromptTemplate,
  VideoSortOption,
  VideoResult,
} from '@/stores/videoStore';
import type { Density } from '@/stores/shared/galleryView';
import type { VideoGenerationParams } from '@lofiaistudio/shared';

export interface VideoGeneratorTabProps {
  prompt: string;
  setPrompt: (value: string) => void;
  negativePrompt: string;
  setNegativePrompt: (value: string) => void;
  params: VideoGenerationParams;
  setParams: (params: VideoGenerationParams) => void;
  isGenerating: boolean;
  videos: GeneratedVideo[];
  selectedVideo: GeneratedVideo | null;
  setSelectedVideo: (video: GeneratedVideo | null) => void;
  viewMode: 'grid' | 'list';
  density: Density;
  setDensity: (d: Density) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (show: boolean) => void;
  savedConfigs: SavedVideoConfig[];
  showSaveConfig: boolean;
  setShowSaveConfig: (show: boolean) => void;
  configName: string;
  setConfigName: (name: string) => void;
  showTemplateMenu: boolean;
  setShowTemplateMenu: (show: boolean) => void;
  showSaveTemplate: boolean;
  setShowSaveTemplate: (show: boolean) => void;
  templateName: string;
  setTemplateName: (name: string) => void;
  promptTemplates: VideoPromptTemplate[];
  executionMode: string;
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  selectedResult: VideoResult | null;
  handleGenerate: () => void;
  downloadVideo: (url: string, filename: string) => Promise<void>;
  handleSaveAsTemplate: () => void;
  handleSaveConfig: () => void;
  handleLoadConfig: (config: SavedVideoConfig) => void;
  getGridTemplateColumns: () => string;
  handleSelectTemplate: (template: VideoPromptTemplate) => void;
}

export interface VideoHistoryTabProps {
  history: GeneratedVideo[];
  filteredAndSortedHistory: GeneratedVideo[];
  selectedResult: VideoResult | null;
  setSelectedResult: (result: VideoResult | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: VideoSortOption;
  setSortBy: (sort: VideoSortOption) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (show: boolean) => void;
  tagInput: string;
  setTagInput: (value: string) => void;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
  togglePlayback: (url: string, id: string) => void;
  downloadVideo: (url: string, filename: string) => Promise<void>;
  removeFromHistory: (id: string) => void;
  handleTagAdd: () => void;
  handleTagRemove: (tag: string) => void;
  handleExportMetadata: () => void;
  handleBatchDownload: () => Promise<void>;
  handleClearHistory: () => void;
}
