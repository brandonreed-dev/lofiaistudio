// ============================================
// Model Download / Catalog Types
// ============================================

import type { Modality, RuntimeType } from './modality.js';
import type { ModelStatus } from './models.js';

/** Where model weights come from (download source). */
export type ModelSource = 'huggingface' | 'ollama-registry';

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error'
  | 'cancelled';

/** A downloadable weight file inside a catalog repo. */
export interface CatalogFile {
  /** Path of the file inside the repo, e.g. "Qwen2.5-0.5B-Instruct-Q4_K_M.gguf". */
  path: string;
  fileName: string;
  size: number;
  quantization?: string;
}

/** Normalized model entry from a catalog (currently HuggingFace). */
export interface CatalogModel {
  repoId: string;
  author: string;
  name: string;
  modality: Modality;
  source: ModelSource;
  /** Best-guess quantizations available, when known. */
  quantizations?: string[];
  downloads?: number;
  likes?: number;
  license?: string;
  pipelineTag?: string;
  /** Lazily populated via the repo-files endpoint. */
  files?: CatalogFile[];
}

/** A tracked model download job (persisted in the `downloads` collection). */
export interface ModelDownloadJob {
  id: string;
  source: ModelSource;
  /** HuggingFace repo id (e.g. "bartowski/Qwen2.5-0.5B-Instruct-GGUF") or Ollama model tag. */
  repoId: string;
  /** File path inside the repo, or the model tag for ollama-registry pulls. */
  fileId: string;
  /** File name on disk (or display name for registry pulls). */
  fileName: string;
  modality: Modality;
  /** Runtime that will own/serve the model once downloaded. */
  targetRuntime: RuntimeType;
  bytesTotal: number;
  bytesDone: number;
  speedBps: number;
  /** Progress percentage for sources that report it directly (e.g. `ollama pull`). */
  progressPercent?: number;
  status: DownloadStatus;
  error?: string;
  /** Absolute path of the downloaded file on disk (completed downloads). */
  localPath?: string;
  createdAt: string;
  updatedAt: string;
}

/** Server → client WebSocket events for download lifecycle updates. */
export type DownloadServerEvent =
  | { type: 'download_progress'; payload: ModelDownloadJob }
  | { type: 'download_complete'; payload: ModelDownloadJob }
  | { type: 'download_error'; payload: ModelDownloadJob };

/**
 * Server → client WebSocket event broadcast when a runtime changes a model's
 * load state (see `RuntimeModelStatusEvent` server-side). Lets clients show
 * progress for slow loads instead of a silent multi-second/minute wait.
 *
 * `state` uses the shared `ModelStatus` union — there used to be a second,
 * reordered copy of the same four members here.
 */
export interface ModelStatusServerEvent {
  type: 'model_status';
  payload: {
    runtime: RuntimeType;
    modelId: string;
    state: ModelStatus;
    /** Human-readable detail (e.g. the failure reason). */
    message?: string;
  };
}

export interface StartDownloadRequest {
  source: ModelSource;
  repoId: string;
  fileId: string;
  fileName: string;
  /** Size in bytes, when known from the catalog. */
  size?: number;
  modality: Modality;
}