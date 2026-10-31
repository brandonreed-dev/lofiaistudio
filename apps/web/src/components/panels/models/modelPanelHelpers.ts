import {
  RUNTIME_LABELS,
  isEmbeddingModel,
  modelSizeBytes,
  type Model,
  type ModelDownloadJob,
  type ModelStatus,
  type RuntimeStatus,
  type RuntimeType,
} from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import type { LoadSemantics, ModelFilters, ModelStats, RuntimeMemory } from './types';

/**
 * Every derivation the Models panel renders, as pure functions.
 *
 * The panel's whole job is reporting what the runtimes and the download manager
 * actually said, so the honesty rules live here rather than in JSX: which
 * runtimes Studio owns weights for, which of them can be loaded at all, and what
 * a job's progress/ETA really are. Components only wire state into these.
 */

/** Runtimes whose weights Studio owns on disk (`~/.lofiaistudio/models/<modality>/`). */
const STUDIO_MANAGED_RUNTIMES: ReadonlySet<RuntimeType> = new Set<RuntimeType>(['llama-cpp', 'transformers']);

/**
 * True when Studio owns the model's weights on disk, i.e. when this panel may
 * delete them. Third-party runtimes (Ollama, Unsloth, ComfyUI…) manage their own
 * stores, so their models are never deleted from here.
 */
export function isStudioManagedModel(model: Model): boolean {
  return STUDIO_MANAGED_RUNTIMES.has(model.runtime);
}

/** True for the runtimes compiled into the app — no external service needed. */
export function isBuiltinRuntime(runtime: RuntimeType): boolean {
  return STUDIO_MANAGED_RUNTIMES.has(runtime);
}

/** Display name for a runtime (`RUNTIME_LABELS`, falling back to the raw id). */
export function runtimeLabel(runtime: RuntimeType): string {
  return RUNTIME_LABELS[runtime] ?? runtime;
}

/**
 * A model's identity inside the panel.
 *
 * A model id alone is not unique: the same id can be advertised by two runtimes
 * (Ollama and llama.cpp both list a file by name), so every comparison — the
 * selected row, the drawer's model — keys on runtime *and* id.
 */
export function modelKey(model: Pick<Model, 'runtime' | 'id'>): string {
  return `${model.runtime}:${model.id}`;
}

const STATUS_LABELS: Record<ModelStatus, string> = {
  loading: 'loading…',
  loaded: 'loaded',
  unloaded: 'unloaded',
  error: 'error',
};

/** Human label for a model's lifecycle state. */
export function modelStatusLabel(status: ModelStatus): string {
  return STATUS_LABELS[status];
}

function metadataOf(model: Model): Record<string, unknown> {
  return model.metadata ?? {};
}

/**
 * The model's size on disk, when the runtime reported one.
 *
 * **Moved to `@lofiaistudio/shared`** (`modelMetadata.ts`) when the Settings panel's "Models
 * on disk" figure needed the same number: a panel importing another panel's internals is how
 * two copies of a rule start to drift. Re-exported here so this panel's call sites and tests
 * are unchanged.
 */
export { modelSizeBytes };

/** The quantization label, from llama.cpp's filename parse or Ollama's details. */
export function modelQuantization(model: Model): string | undefined {
  const metadata = metadataOf(model);
  if (typeof metadata.quantization === 'string' && metadata.quantization) return metadata.quantization;
  const details = metadata.details;
  if (details && typeof details === 'object') {
    const level = (details as Record<string, unknown>).quantization_level;
    if (typeof level === 'string' && level) return level;
  }
  return undefined;
}

/** The model family (Ollama's `details.family`), when it is known. */
export function modelFamily(model: Model): string | undefined {
  const details = metadataOf(model).details;
  if (details && typeof details === 'object') {
    const family = (details as Record<string, unknown>).family;
    if (typeof family === 'string' && family) return family;
  }
  return undefined;
}

/**
 * How this model's runtime behaves when asked to load it.
 *
 * The table is deliberately explicit, because the endpoint answers `true` for
 * cases where nothing was loaded:
 *
 * | runtime | `loadModel()` |
 * | --- | --- |
 * | `llama-cpp` | loads the GGUF into a session (real) |
 * | `transformers` | builds the ONNX pipeline (real) |
 * | `unsloth` | POSTs a load for image/video; returns `true` for text/audio without doing anything |
 * | `ollama` | `POST /api/pull` — a download, not a memory load |
 * | `comfyui`, `qwen3-asr`, `qwen3-tts` | flips a flag in the adapter's own cached list |
 */
export function loadSemantics(model: Model): LoadSemantics {
  if (model.runtime === 'llama-cpp' || model.runtime === 'transformers') return 'memory';
  if (model.runtime === 'unsloth') {
    return model.modality === 'image' || model.modality === 'video' ? 'memory' : 'bookkeeping';
  }
  if (model.runtime === 'ollama') return 'pull';
  return 'bookkeeping';
}

/** The drawer's load/unload button label, or `null` when there is no honest action. */
export function loadActionLabel(model: Model): string | null {
  const semantics = loadSemantics(model);
  if (semantics === 'bookkeeping') return null;
  // An embedder has no chat session to load into this runtime's text pipeline, and a file whose
  // architecture the engine rejected will fail the same way again — neither gets a button.
  if (isEmbeddingModel(model) || unsupportedArchitecture(model)) return null;
  if (model.status === 'loaded') return 'Unload from memory';
  return semantics === 'pull' ? 'Pull model' : 'Load into memory';
}

/** Which endpoint the button calls: `load`, `unload`, or none. */
export function loadActionKind(model: Model): 'load' | 'unload' | null {
  if (loadSemantics(model) === 'bookkeeping') return null;
  if (isEmbeddingModel(model) || unsupportedArchitecture(model)) return null;
  return model.status === 'loaded' ? 'unload' : 'load';
}

/** Why the button says what it says. */
export function loadActionHint(model: Model): string {
  const arch = unsupportedArchitecture(model);
  if (arch) {
    return (
      `This file's architecture (${arch}) is newer than the engine bundled with Studio, so it cannot be ` +
      'loaded here. Run it through a local llama.cpp server (Servers → Add server) and select the model it ' +
      'reports, or use an engine that supports it.'
    );
  }
  if (isEmbeddingModel(model)) {
    return (
      'An embedding model: the vector index uses it, chat does not. Its load is per-request, so there ' +
      'is nothing to keep in memory here.'
    );
  }
  const semantics = loadSemantics(model);
  if (semantics === 'pull') {
    return 'Ollama loads models on demand — pulling fetches the weights into its own store.';
  }
  if (semantics === 'memory') {
    return 'Loads the weights now; the runtime reports the state over /ws, so this row updates live.';
  }
  return `${runtimeLabel(model.runtime)} loads models on demand and does not report a memory state, so Studio cannot load or unload this one.`;
}

/**
 * The role chip a model earns, or `undefined` for the default (a chat model, which needs no chip).
 *
 * The runtime classifies files from their own GGUF header (`ggufRoles.ts`): an encoder family is an
 * **embedding** model, and offering it to a conversation would produce nothing.
 */
export function modelRoleLabel(model: Model): string | undefined {
  return isEmbeddingModel(model) ? 'embedding' : undefined;
}

/**
 * The projector and/or draft head the runtime found beside this file.
 *
 * They are not models (they cannot be loaded alone), so they are reported on the model they belong to —
 * which is also what makes "this model has a vision projector, use the server command" sayable.
 */
export function modelAttachments(model: Model): Array<{ label: string; file: string }> {
  const metadata = model.metadata ?? {};
  const projector = metadata.mmprojFile;
  const draft = metadata.draftFile;
  return [
    ...(typeof projector === 'string' ? [{ label: 'vision/audio projector', file: projector }] : []),
    ...(typeof draft === 'string' ? [{ label: 'draft head', file: draft }] : []),
  ];
}

/**
 * Why this file cannot be loaded by its runtime, when the engine said so.
 *
 * Learned from an actual load attempt rather than guessed from a name: `llama-cpp` records the architecture
 * when `llama.cpp` rejects it, so the panel can name the remedy instead of showing a raw native string.
 */
export function unsupportedArchitecture(model: Model): string | undefined {
  const value = (model.metadata ?? {}).unsupportedArchitecture;
  return typeof value === 'string' ? value : undefined;
}

/** Search + the three filters, as one pure derivation. */
export function filterModels(models: Model[], filters: ModelFilters): Model[] {
  const query = filters.search.trim().toLowerCase();
  return models.filter((model) => {
    if (filters.modality !== 'all' && model.modality !== filters.modality) return false;
    if (filters.runtime !== 'all' && model.runtime !== filters.runtime) return false;
    if (filters.status !== 'all' && model.status !== filters.status) return false;
    if (!query) return true;
    return `${model.name} ${model.id} ${model.runtime}`.toLowerCase().includes(query);
  });
}

/** The four stat cards' numbers, counted from the real list. */
export function modelStats(models: Model[]): ModelStats {
  let onDiskBytes = 0;
  let sized = 0;
  for (const model of models) {
    const size = modelSizeBytes(model);
    if (size === undefined) continue;
    onDiskBytes += size;
    sized += 1;
  }
  return {
    total: models.length,
    loaded: models.filter((model) => model.status === 'loaded').length,
    onDiskBytes,
    sized,
  };
}

/**
 * The drawer's key/value rows. Only fields the model really carries are listed —
 * a runtime that reports no quantization gets no Quantization row.
 */
export function describeModel(model: Model): Array<{ label: string; value: string }> {
  const size = modelSizeBytes(model);
  const rows: Array<{ label: string; value: string }> = [
    { label: 'ID', value: model.id },
    { label: 'Modality', value: model.modality },
    { label: 'Runtime', value: runtimeLabel(model.runtime) },
    { label: 'Status', value: modelStatusLabel(model.status) },
    { label: 'Size', value: size === undefined ? '—' : formatBytes(size) },
  ];
  const quantization = modelQuantization(model);
  if (quantization) rows.push({ label: 'Quantization', value: quantization });
  const family = modelFamily(model);
  if (family) rows.push({ label: 'Family', value: family });
  if ('contextLength' in model && model.contextLength) {
    rows.push({ label: 'Context', value: `${model.contextLength.toLocaleString()} tokens` });
  }
  if (model.source) rows.push({ label: 'Source', value: model.source });
  if (model.localPath) rows.push({ label: 'On disk', value: model.localPath });
  // What the runtime read from the file's own header: an encoder is a different kind of model, and the
  // projector/draft head beside it is the reason a server command would need an extra flag.
  const role = modelRoleLabel(model);
  if (role) rows.push({ label: 'Role', value: role });
  for (const attachment of modelAttachments(model)) {
    rows.push({ label: attachment.label, value: attachment.file });
  }
  return rows;
}

/** 0–100, from bytes when they are known and from the reported percentage otherwise. */
export function downloadProgress(job: ModelDownloadJob): number {
  if (job.bytesTotal > 0) return Math.min(100, (job.bytesDone / job.bytesTotal) * 100);
  return Math.min(100, job.progressPercent ?? 0);
}

/** Seconds remaining, from the real transfer rate — `null` when there is nothing to estimate. */
export function downloadEtaSeconds(job: ModelDownloadJob): number | null {
  if (job.status !== 'downloading' || job.speedBps <= 0) return null;
  const remaining = job.bytesTotal - job.bytesDone;
  if (remaining <= 0) return null;
  return remaining / job.speedBps;
}

/** `45s left` / `3m left` / `2h left`. */
export function formatEta(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m left`;
  return `${Math.round(minutes / 60)}h left`;
}

/** True while a job is queued, running or paused — i.e. still "in flight". */
export function isActiveDownload(job: ModelDownloadJob): boolean {
  return job.status === 'queued' || job.status === 'downloading' || job.status === 'paused';
}

/** Active jobs first, newest first inside each group. */
export function sortDownloads(jobs: ModelDownloadJob[]): ModelDownloadJob[] {
  return [...jobs].sort((a, b) => {
    const group = (job: ModelDownloadJob) => (isActiveDownload(job) ? 0 : 1);
    return group(a) - group(b) || (a.updatedAt < b.updatedAt ? 1 : -1);
  });
}

/**
 * A finished job whose file Studio owns on disk.
 *
 * An Ollama pull is managed by Ollama (`~/.ollama`), so deleting "the downloaded
 * file" for one would 404 against `~/.lofiaistudio/models/`.
 */
export function canDeleteDownloadedFile(job: ModelDownloadJob): boolean {
  return job.status === 'completed' && job.source === 'huggingface';
}

/**
 * The memory figure to show, from the first runtime that reports one.
 *
 * Only ComfyUI advertises `vramUsage`/`vramTotal` today (its `/system_stats`
 * reports bytes), so when no runtime does, the card says so instead of drawing a
 * bar from a number nobody sent.
 */
export function runtimeMemory(runtimes: RuntimeStatus[]): RuntimeMemory | null {
  for (const status of runtimes) {
    if (status.vramUsage === undefined || status.vramTotal === undefined) continue;
    return { runtime: status.type, usedBytes: status.vramUsage, totalBytes: status.vramTotal };
  }
  return null;
}
