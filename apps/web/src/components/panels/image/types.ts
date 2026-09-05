import type {
  GeneratedImage,
  SavedImageConfig,
  PromptTemplate,
  ImageSortOption,
} from '@/stores/imageStore';
import type { Density } from '@/stores/shared/galleryView';
import type { ImageGenerationParams } from '@lofiaistudio/shared';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';

export interface ImageGeneratorTabProps {
  tab: string;
  showParams: boolean;
  setShowParams: (show: boolean) => void;
  params: ImageGenerationParams;
  setParams: (params: ImageGenerationParams) => void;
  prompt: string;
  setPrompt: (value: string) => void;
  negativePrompt: string;
  setNegativePrompt: (value: string) => void;
  mode: 'text-to-image' | 'image-to-image';
  setMode: (mode: 'text-to-image' | 'image-to-image') => void;
  referenceImage: string | null;
  referenceImageFile: File | null;
  isGenerating: boolean;
  images: GeneratedImage[];
  selectedImage: GeneratedImage | null;
  setSelectedImage: (image: GeneratedImage | null) => void;
  viewMode: 'grid' | 'single';
  density: Density;
  setDensity: (d: Density) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (show: boolean) => void;
  savedConfigs: SavedImageConfig[];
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
  promptTemplates: PromptTemplate[];
  selectedWorkflowId: string | null;
  setSelectedWorkflowId: (id: string | null) => void;
  showWorkflowSelector: boolean;
  setShowWorkflowSelector: (show: boolean) => void;
  imageWorkflows: WorkflowType[];
  workflows: WorkflowType[];
  showAdvancedParams: boolean;
  setShowAdvancedParams: (show: boolean) => void;
  showDensityMenu: boolean;
  setShowDensityMenu: (show: boolean) => void;
  lightboxZoom: number;
  lightboxPan: { x: number; y: number };
  handleLightboxWheel: (e: React.WheelEvent) => void;
  handleLightboxMouseDown: (e: React.MouseEvent) => void;
  handleLightboxMouseMove: (e: React.MouseEvent) => void;
  handleLightboxMouseUp: () => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
  executionMode: string;
  handleGenerate: () => void;
  downloadImage: (url: string, filename: string) => Promise<void>;
  handleReferenceImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleReferenceImageDrop: (e: React.DragEvent) => void;
  removeReferenceImage: () => void;
  handleAspectRatioSelect: (preset: { width: number; height: number }) => void;
  handleSelectTemplate: (template: PromptTemplate) => void;
  handleSaveAsTemplate: () => void;
  handleBatchDownload: () => void;
  handleSaveConfig: () => void;
  handleLoadConfig: (config: SavedImageConfig) => void;
  getGridTemplateColumns: () => string;
  pushToast: (message: string) => void;
  handleExportMetadata: () => void;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
  selectedHistoryImage: GeneratedImage | null;
  setSelectedHistoryImage: (image: GeneratedImage | null) => void;
}

export interface ImageHistoryTabProps {
  images: GeneratedImage[];
  filteredAndSortedImages: GeneratedImage[];
  selectedHistoryImage: GeneratedImage | null;
  setSelectedHistoryImage: (image: GeneratedImage | null) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: ImageSortOption;
  setSortBy: (sort: ImageSortOption) => void;
  showStarsOnly: boolean;
  setShowStarsOnly: (show: boolean) => void;
  savedConfigs: SavedImageConfig[];
  promptTemplates: PromptTemplate[];
  tagInput: string;
  setTagInput: (value: string) => void;
  toggleStar: (id: string) => void;
  isStarred: (id: string) => boolean;
  getTags: (id: string) => string[];
  handleBatchDownload: () => void;
  handleExportMetadata: () => void;
  handleLoadConfig: (config: SavedImageConfig) => void;
  deleteConfig: (id: string) => void;
  deletePromptTemplate: (id: string) => void;
  clearImages: () => void;
  handleTagAdd: () => void;
  handleTagRemove: (tag: string) => void;
  pushToast: (message: string) => void;
  downloadImage: (url: string, filename: string) => Promise<void>;
  viewMode: 'grid' | 'single';
  density: Density;
  getGridTemplateColumns: () => string;
}
