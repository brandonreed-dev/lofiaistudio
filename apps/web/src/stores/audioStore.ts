import { create } from 'zustand';
import type { AudioParams, Patch, TranscriptSegment } from '@lofiaistudio/shared';
import { applyPatch, defined } from '@lofiaistudio/shared';
import {
  createCappedHistorySlice,
  createPromptTemplatesSlice,
  createSavedConfigsSlice,
  createSortFilterSlice,
  createStarredSlice,
  createTaggingSlice,
  reviveDateFields,
  STORAGE_KEYS,
  type CappedHistorySlice,
  type PromptTemplatesSlice,
  type SavedConfigsSlice,
  type SortFilterSlice,
  type StarredSlice,
  type TaggingSlice,
} from './shared';
import { projectIdForCreate } from './projectScopeStore';

export type AudioMode = 'stt' | 'tts';
export type AudioSortOption = 'newest' | 'oldest' | 'duration-asc' | 'duration-desc';

/** @legacy alias kept for existing panel imports */
export type SortOption = AudioSortOption;

/** @legacy alias re-exported from shared */
export type Density = 'compact' | 'comfortable' | 'spacious';

export interface TranscriptionResult {
  id: string;
  text: string;
  duration: number;
  audioFileName: string;
  timestamp: Date;
  language?: string;
  /**
   * Model that produced this result, recorded at generation time. The card shows
   * `model · duration`; without this it could only be guessed from whichever
   * model happens to be selected by the time the result is read.
   */
  modelId?: string;
  modelName?: string;
  /**
   * Timed spans, when the engine reported them. Always absent in this build (see
   * `TranscriptSegment`) — the card renders timestamped rows only when they
   * exist, and exports `.srt` instead of `.txt` for the same reason.
   */
  segments?: TranscriptSegment[];
  /** The project this transcript was produced in — stamped at the entry point (see `GeneratedImage.projectId`). */
  projectId?: string;
}

export interface SynthesisResult {
  id: string;
  text: string;
  audioUrl: string;
  duration: number;
  timestamp: Date;
  voice: string;
  /** Model that produced this result (see `TranscriptionResult.modelId`). */
  modelId?: string;
  modelName?: string;
  /** Speed actually requested, so "Reuse" restores it and the card can show it. */
  speed?: number;
  /** The project this clip was produced in — stamped at the entry point (see `GeneratedImage.projectId`). */
  projectId?: string;
}

export type AudioResult =
  { type: 'transcription'; data: TranscriptionResult } | { type: 'synthesis'; data: SynthesisResult };

export interface SavedAudioConfig {
  id: string;
  name: string;
  mode: AudioMode;
  params: AudioParams;
  sttModelId?: string | null;
  ttsModelId?: string | null;
  text?: string;
  /** Optional free-text note shown alongside the template (mirrors image configs). */
  description?: string;
  createdAt: string;
}

export interface AudioPromptTemplate {
  id: string;
  name: string;
  text: string;
  createdAt: string;
}

interface AudioState
  extends
    SortFilterSlice<AudioSortOption>,
    StarredSlice,
    TaggingSlice,
    CappedHistorySlice<AudioResult>,
    PromptTemplatesSlice<AudioPromptTemplate>,
    SavedConfigsSlice<SavedAudioConfig> {
  // Mode
  mode: AudioMode;
  setMode: (mode: AudioMode) => void;
  selectedSttModel: string | null;
  setSelectedSttModel: (modelId: string | null) => void;
  selectedTtsModel: string | null;
  setSelectedTtsModel: (modelId: string | null) => void;

  /**
   * Provider (runtime) chosen before the model, per mode. Kept separate from
   * the model so switching STT→TTS keeps each side's runtime selection.
   */
  sttProvider: string | null;
  setSttProvider: (provider: string | null) => void;
  ttsProvider: string | null;
  setTtsProvider: (provider: string | null) => void;

  // STT state
  audioFile: File | null;
  audioDataUrl: string | null;
  setAudioFile: (file: File | null) => void;
  setAudioDataUrl: (url: string | null) => void;

  // TTS state
  text: string;
  setText: (text: string) => void;

  // Parameters
  params: AudioParams;
  setParams: (params: Patch<AudioParams>) => void;

  // Processing state
  isProcessing: boolean;
  setIsProcessing: (processing: boolean) => void;

  /** Transient error banner text shared by generation + recording flows (never persisted). */
  errorMessage: string | null;
  setErrorMessage: (message: string | null) => void;

  // Results (current session)
  transcriptions: TranscriptionResult[];
  addTranscription: (result: TranscriptionResult) => void;
  clearTranscriptions: () => void;

  syntheses: SynthesisResult[];
  addSynthesis: (result: SynthesisResult) => void;
  clearSyntheses: () => void;

  // Saved configs (legacy multi-arg API)
  saveConfig: (
    name: string,
    mode: AudioMode,
    params: AudioParams,
    sttModelId?: string | null,
    ttsModelId?: string | null,
    text?: string,
    description?: string,
  ) => void;
  loadConfigIntoGenerator: (config: SavedAudioConfig) => void;

  // Prompt templates (legacy positional API)
  addPromptTemplate: (name: string, text: string) => void;

  // Audio playback
  currentlyPlaying: string | null;
  setCurrentlyPlaying: (id: string | null) => void;

  // Selected detail
  selectedResult: AudioResult | null;
  setSelectedResult: (result: AudioResult | null) => void;
}

function reviveAudioResult(raw: AudioResult): AudioResult {
  if (raw.type === 'transcription') {
    return { type: 'transcription', data: reviveDateFields(raw.data, ['timestamp']) };
  }
  return { type: 'synthesis', data: reviveDateFields(raw.data, ['timestamp']) };
}

export const useAudioStore = create<AudioState>()((set, get, api) => ({
  // Mode
  mode: 'stt',
  setMode: (mode) => set({ mode }),
  selectedSttModel: null,
  setSelectedSttModel: (modelId) => set({ selectedSttModel: modelId }),
  selectedTtsModel: null,
  setSelectedTtsModel: (modelId) => set({ selectedTtsModel: modelId }),
  sttProvider: null,
  setSttProvider: (sttProvider) => set({ sttProvider }),
  ttsProvider: null,
  setTtsProvider: (ttsProvider) => set({ ttsProvider }),

  // STT state
  audioFile: null,
  setAudioFile: (file) => set({ audioFile: file }),
  audioDataUrl: null,
  setAudioDataUrl: (url) => set({ audioDataUrl: url }),

  // TTS state
  text: '',
  setText: (text) => set({ text }),

  // Parameters
  params: {
    language: 'auto',
    translate: false,
    speed: 1.0,
    pitch: 1.0,
    outputFormat: 'wav',
    // Compute device for the built-in transformers.js engine: CPU is the most
    // compatible default and the Parameters panel exposes the override. Other
    // runtimes ignore the field (only this engine runs ONNX locally).
    device: 'cpu',
  },
  setParams: (newParams) =>
    set((state) => ({
      params: applyPatch(state.params, newParams),
    })),

  // Processing state
  isProcessing: false,
  setIsProcessing: (processing) => set({ isProcessing: processing }),

  errorMessage: null,
  setErrorMessage: (errorMessage) => set({ errorMessage }),

  // Results (current session; each addition also lands in shared history)
  transcriptions: [],
  addTranscription: (result) => {
    // Stamped at the entry point: a transcript belongs to the project it was produced in. The history
    // row and the live list share the one object, so they cannot disagree.
    const stamped = result.projectId ? result : { ...result, projectId: projectIdForCreate() };
    set((state) => ({ transcriptions: [stamped, ...state.transcriptions] }));
    get().addToHistory({ type: 'transcription', data: stamped });
  },
  clearTranscriptions: () => set({ transcriptions: [] }),

  syntheses: [],
  addSynthesis: (result) => {
    const stamped = result.projectId ? result : { ...result, projectId: projectIdForCreate() };
    set((state) => ({ syntheses: [stamped, ...state.syntheses] }));
    get().addToHistory({ type: 'synthesis', data: stamped });
  },
  clearSyntheses: () => set({ syntheses: [] }),

  // Shared slices: sort/filter, starring, tagging, history, templates, configs
  ...createSortFilterSlice<AudioState, AudioSortOption>({ defaultSort: 'newest' })(set, get, api),
  ...createStarredSlice<AudioState>({ storageKey: STORAGE_KEYS.audio.starredIds })(set, get, api),
  ...createTaggingSlice<AudioState>({ storageKey: STORAGE_KEYS.audio.tags })(set, get, api),
  ...createCappedHistorySlice<AudioState, AudioResult>({
    storageKey: STORAGE_KEYS.audio.history,
    limit: 500,
    getId: (result) => result.data.id,
    revive: reviveAudioResult,
  })(set, get, api),
  ...createPromptTemplatesSlice<AudioState, AudioPromptTemplate>({
    storageKey: STORAGE_KEYS.audio.promptTemplates,
    prepend: true,
  })(set, get, api),
  ...createSavedConfigsSlice<AudioState, SavedAudioConfig>({
    storageKey: STORAGE_KEYS.audio.savedConfigs,
    prepend: true,
  })(set, get, api),

  // Legacy public aliases over the shared slices
  saveConfig: (name, mode, params, sttModelId, ttsModelId, text, description) => {
    get().addSavedConfig({
      name,
      mode,
      params: { ...params },
      ...defined('sttModelId', sttModelId ?? undefined),
      ...defined('ttsModelId', ttsModelId ?? undefined),
      ...defined('text', text),
      ...defined('description', description),
    });
  },
  loadConfigIntoGenerator: (config) => {
    set({
      mode: config.mode,
      params: { ...config.params },
      selectedSttModel: config.sttModelId ?? null,
      selectedTtsModel: config.ttsModelId ?? null,
      text: config.text || '',
    });
  },
  addPromptTemplate: (name, text) => {
    get().addTemplate({ name, text });
  },

  // Audio playback
  currentlyPlaying: null,
  setCurrentlyPlaying: (id) => set({ currentlyPlaying: id }),

  // Selected detail
  selectedResult: null,
  setSelectedResult: (result) => set({ selectedResult: result }),
}));
