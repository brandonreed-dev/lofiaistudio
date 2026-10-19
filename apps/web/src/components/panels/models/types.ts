import type { ModelStatus, Modality, RuntimeType } from '@lofiaistudio/shared';

/** The three views the panel switches between. */
export type ModelsPanelTab = 'installed' | 'catalog' | 'downloads';

/** How the installed list is laid out. */
export type ModelViewMode = 'list' | 'grid';

/** Modality filter: `all`, or one of the five real modalities. */
export type ModelModalityFilter = 'all' | Modality;

/** Runtime filter: `all`, or one of the runtime ids an adapter is registered for. */
export type ModelRuntimeFilter = 'all' | RuntimeType;

/** Load-state filter. */
export type ModelStatusFilter = 'all' | ModelStatus;

/** The four filter axes the filter bar sets and the list reads. */
export interface ModelFilters {
  search: string;
  modality: ModelModalityFilter;
  runtime: ModelRuntimeFilter;
  status: ModelStatusFilter;
}

/**
 * What a runtime's `loadModel()` *actually* does, so the panel never claims a
 * model was loaded when nothing happened. See `loadSemantics()`.
 *
 * - `memory` — the weights are really loaded (llama.cpp, transformers.js, and
 *   Unsloth's image/video checkpoints).
 * - `pull` — "load" means *download* (Ollama shells out to `POST /api/pull`).
 * - `bookkeeping` — the adapter only flips a flag in its own cached list, or
 *   returns `true` without doing anything (ComfyUI, Qwen3 ASR/TTS, Unsloth's
 *   text/audio path), so there is no honest load action to offer.
 */
export type LoadSemantics = 'memory' | 'pull' | 'bookkeeping';

/** The Installed tab's stat row. */
export interface ModelStats {
  total: number;
  loaded: number;
  /** Sum of the sizes the runtimes reported, in bytes. */
  onDiskBytes: number;
  /** How many models reported a size — the rest are unknown, not zero. */
  sized: number;
}

/** The memory figure a runtime reports for this machine, when it reports one. */
export interface RuntimeMemory {
  runtime: RuntimeType;
  usedBytes: number;
  totalBytes: number;
}
