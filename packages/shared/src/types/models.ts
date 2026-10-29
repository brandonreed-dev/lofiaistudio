// ============================================
// Model Types
// ============================================

import type { CloudProvider, Modality } from './modality.js';
import type { RuntimeType } from './modality.js';
import type { Model3DFormat } from './params.js';

/** Lifecycle states a model moves through while a runtime loads/unloads it. */
export type ModelStatus = 'loading' | 'loaded' | 'unloaded' | 'error';

export interface BaseModel {
  id: string;
  name: string;
  modality: Modality;
  status: ModelStatus;
  runtime: RuntimeType;
  metadata?: Record<string, unknown>;
  type?: string;
  /** Where the weights came from, when downloaded through Studio. */
  source?: import('./downloads.js').ModelSource;
  /** Absolute path on disk, when downloaded through Studio. */
  localPath?: string;
  /**
   * True when the weights come from the shipped bundle (`defaults/models/…`) rather than the user's own
   * models directory.
   *
   * The engines scan the user's root first, so a name in both places is reported once, as **not**
   * bundled: the copy on disk is theirs. The flag exists so a panel never offers to delete a file the
   * Studio ships — the server refuses that with a 409, and a button that can only fail is worse than no
   * button.
   */
  bundled?: boolean;
}

export interface TextModel extends BaseModel {
  modality: 'text';
  contextLength?: number;
  supportsStreaming?: boolean;
  supportsVision?: boolean;
}

export interface ImageModel extends BaseModel {
  modality: 'image';
  defaultWidth?: number;
  defaultHeight?: number;
  maxBatchSize?: number;
}

export interface AudioModel extends BaseModel {
  modality: 'audio';
  type: 'stt' | 'tts';
  sampleRate?: number;
  languages?: string[];
  /**
   * Voice names this model can speak with, when it has any.
   *
   * Kokoro ships its voices as `voices/<name>.bin` packs inside the repo, so the
   * names are read from disk. A model with no voice packs (MMS-TTS, Whisper) has
   * none, and the Audio panel then hides the Voice control instead of offering an
   * empty list.
   */
  voices?: string[];
}

export interface VideoModel extends BaseModel {
  modality: 'video';
  defaultWidth?: number;
  defaultHeight?: number;
  maxFps?: number;
  durationLimit?: number;
  defaultFps?: number;
  maxFrames?: number;
}

export interface Model3DModel extends BaseModel {
  modality: '3d';
  defaultFormat?: Model3DFormat;
  supportsTexturing?: boolean;
  supportsImageTo3D?: boolean;
  maxBatchSize?: number;
}

export type Model = TextModel | ImageModel | AudioModel | VideoModel | Model3DModel;

/**
 * Response body of `GET /api/cloud-providers/:id/models`.
 *
 * `degraded` is true when the provider's live catalog could not be fetched and
 * a curated fallback list was returned instead.
 */
export interface CloudModelCatalogResponse {
  provider: CloudProvider;
  modality: Modality;
  models: CloudCatalogModel[];
  degraded: boolean;
}

/**
 * A model offered by a cloud provider.
 *
 * Cloud catalogs live server-side and change without warning, so these carry
 * no local weight/load state (`status`/`localPath`) and the UI always allows a
 * free-form custom model id as an escape hatch.
 */
export interface CloudCatalogModel {
  id: string;
  name: string;
  provider: CloudProvider;
  modality: Modality;
  contextLength?: number;
}
