import { EventEmitter } from 'events';
import { spawn } from 'child_process';
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, unlinkSync } from 'fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { basename, dirname, join } from 'path';
import { Readable } from 'stream';
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web';
import type {
  CatalogFile,
  CatalogModel,
  DownloadServerEvent,
  ModelDownloadJob,
  Modality,
  StartDownloadRequest,
} from '@lofiaistudio/shared';
import { defined, type Patch } from '@lofiaistudio/shared';
import { modelsRoot, modelsRootsFor } from './modelsDir.js';
import { downloadRepository, settingsRepository } from './repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('model-downloads');

const HF_API_BASE = 'https://huggingface.co/api';
const HF_RESOLVE_BASE = 'https://huggingface.co';
const DEFAULT_MAX_CONCURRENT = 2;
const PROGRESS_EMIT_INTERVAL_MS = 500;
const HF_MAX_REDIRECTS = 5;

/** Minimal fetch-like contract used internally (mirrors the parts of `fetch` we use). */
export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body?: NodeWebReadableStream | null;
  json(): Promise<unknown>;
}

/** Injectable alternative to the default internal HTTP client. */
export type DownloadFetch = (
  url: string,
  options?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<FetchResponseLike>;

/**
 * Default HTTP client for HuggingFace. Node's undici fetch hits an
 * `ECONNRESET` during the TLS handshake to huggingface.co on this machine /
 * IPv6 path, so we go through `node:https`/`node:http` with `family: 4`.
 * Follows redirects (HF `resolve` URLs redirect to a CDN) and honors aborts.
 */
function nodeHfFetch(
  url: string,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<FetchResponseLike> {
  return nodeFetchInternal(url, options, HF_MAX_REDIRECTS);
}

function nodeFetchInternal(
  url: string,
  options: { headers?: Record<string, string>; signal?: AbortSignal },
  redirectsLeft: number,
): Promise<FetchResponseLike> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const transport = u.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = transport(
      {
        hostname: u.hostname,
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        method: 'GET',
        headers: options.headers,
        // Force IPv4 — avoids the ECONNRESET seen with default IPv6 resolution.
        family: 4,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Follow HuggingFace redirects to the LFS CDN.
        if (redirectsLeft > 0 && [301, 302, 303, 307, 308].includes(status)) {
          const location = res.headers['location'];
          if (location) {
            res.resume();
            resolve(nodeFetchInternal(new URL(location, url).toString(), options, redirectsLeft - 1));
            return;
          }
        }
        const body = Readable.toWeb(res);
        resolve({
          ok: status >= 200 && status < 300,
          status,
          headers: {
            get: (name: string) => (res.headers[name.toLowerCase()] as string | undefined) ?? null,
          },
          body,
          json: async () => {
            const reader = body.getReader();
            const chunks: Uint8Array[] = [];
            let total = 0;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              chunks.push(value);
              total += value.length;
            }
            const buffer = new Uint8Array(total);
            let offset = 0;
            for (const chunk of chunks) {
              buffer.set(chunk, offset);
              offset += chunk.length;
            }
            return JSON.parse(new TextDecoder().decode(buffer));
          },
        });
      },
    );
    req.on('error', reject);
    const onAbort = () => req.destroy(new Error('Download aborted'));
    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
    req.end();
  });
}

export interface ModelDownloadManagerOptions {
  /**
   * Explicit override for the directory that *contains* `models/`.
   * When omitted the models root is resolved from `LOFIAISTUDIO_MODELS_DIR`,
   * then the `modelsDir` app setting, then `<media root>/models`.
   */
  configDir?: string;
  /** Injectable fetch for tests; defaults to an IPv4-safe node:https client. */
  fetchImpl?: DownloadFetch;
  maxConcurrent?: number;
  now?: () => string;
}

type AbortIntent = 'pause' | 'cancel';

/** Maps a HuggingFace pipeline_tag to a Studio modality (best effort). */
export function modalityForPipelineTag(tag?: string): Modality {
  switch (tag) {
    case 'text-to-image':
    case 'image-to-image':
    case 'unconditional-image-generation':
    case 'inpainting':
      return 'image';
    case 'automatic-speech-recognition':
    case 'text-to-speech':
    case 'audio-classification':
    case 'text-to-audio':
      return 'audio';
    case 'text-to-video':
      return 'video';
    default:
      // GGUF repos are overwhelmingly LLMs; treat unknown tags as text.
      return 'text';
  }
}

/** Best-effort quantization label from a GGUF file name (e.g. "Q4_K_M"). */
export function quantizationForFileName(fileName: string): string | undefined {
  const match = fileName.match(/(IQ[1-4]\w*|Q[2-8][\w_]*|F16|BF16|FP16|F32)/i);
  return match?.[1]?.toUpperCase();
}

/**
 * Pipeline tags the audio catalog searches, one per speech direction. These are
 * the ONNX repos the built-in transformers.js engine runs, and HuggingFace keeps
 * them under separate tags — so a catalog that only queried transcription could
 * never surface a text-to-speech model. Keep in sync with `classifyModelDir`.
 */
const AUDIO_PIPELINE_TAGS = [
  { tag: 'automatic-speech-recognition', defaultQuery: 'whisper' },
  { tag: 'text-to-speech', defaultQuery: 'tts' },
] as const;

/** Maps raw HuggingFace search entries to catalog models. */
function toCatalogModels(items: Array<Record<string, unknown>>, audioSearch: boolean): CatalogModel[] {
  return items.map((item) => {
    const repoId = String(item.id ?? item.modelId ?? '');
    const pipelineTag = typeof item.pipeline_tag === 'string' ? item.pipeline_tag : undefined;
    const tags = Array.isArray(item.tags) ? (item.tags as string[]) : [];
    const license = tags.find((t) => t.startsWith('license:'))?.slice('license:'.length);
    return {
      repoId,
      author: repoId.includes('/') ? (repoId.split('/')[0] ?? '') : '',
      name: repoId.includes('/') ? repoId.split('/').slice(1).join('/') : repoId,
      modality: audioSearch ? 'audio' : modalityForPipelineTag(pipelineTag),
      source: 'huggingface' as const,
      ...defined('downloads', typeof item.downloads === 'number' ? item.downloads : undefined),
      ...defined('likes', typeof item.likes === 'number' ? item.likes : undefined),
      ...defined('license', license),
      ...defined('pipelineTag', pipelineTag),
      quantizations: tags.filter((t) => /^(IQ|Q)\d/i.test(t)),
    };
  });
}

/**
 * Merges catalog pages (one per pipeline tag) into a single list: most
 * downloaded first, one entry per repo even when a repo carries both tags.
 */
function mergeCatalogPages(pages: CatalogModel[][]): CatalogModel[] {
  const byRepo = new Map<string, CatalogModel>();
  for (const page of pages) {
    for (const model of page) {
      const existing = byRepo.get(model.repoId);
      if (!existing || (model.downloads ?? 0) > (existing.downloads ?? 0)) {
        byRepo.set(model.repoId, model);
      }
    }
  }
  return [...byRepo.values()].sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0));
}

/**
 * transformers.js repos (audio) need their config/tokenizer files AND the
 * `onnx/` weights, with sub-directory structure preserved on disk. This
 * whitelist keeps downloads small (no .bin/.safetensors full-precision weights).
 * Keep in sync with `TransformersAudioAdapter.getModels()`.
 */
const AUDIO_REPO_BASENAMES = new Set([
  'config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'generation_config.json',
  'vocab.json',
  'merges.txt',
  'special_tokens_map.json',
  'added_tokens.json',
  'normalizer.json',
]);

/**
 * Directories holding voice/speaker packs. Voice-capable TTS families (e.g.
 * the Supertonic pipeline) load a speaker embedding from `voices/*.bin`, so
 * those files must come along with the weights; matching the directory keeps
 * the *model* `.bin` weights (pytorch_model.bin) out of the download set.
 */
const AUDIO_VOICE_ASSET_DIRS = /(^|\/)(voices|spkemb|speaker_embeddings)\//;

function isAudioRepoFile(path: string): boolean {
  const lower = path.toLowerCase();
  if (lower.endsWith('.onnx') || lower.endsWith('.onnx_data')) return true;
  if (AUDIO_VOICE_ASSET_DIRS.test(lower) && lower.endsWith('.bin')) return true;
  const base = basename(lower);
  return AUDIO_REPO_BASENAMES.has(base);
}

/** Sanitized on-disk directory name for a downloaded HuggingFace repo. */
export function repoModelDirName(repoId: string): string {
  return basename(repoId).replace(/[^a-zA-Z0-9._-]/g, '_');
}

function toError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
/**
 * Downloads model weights into the Studio-managed models directory
 * (`<models root>/<modality>/`) and tracks jobs in the `downloads`
 * collection. The models root defaults to `<media root>/models`
 * (`~/.lofiaistudio/models`) and can be redirected with the `modelsDir` setting
 * or `LOFIAISTUDIO_MODELS_DIR`. HTTP downloads from HuggingFace are resumable via
 * Range requests. Emits `DownloadServerEvent`s on the 'event' channel for the
 * WebSocket layer to broadcast.
 */
/**
 * A file name that cannot escape its modality directory.
 *
 * One predicate, three readers: `hasLocalModel` and `deleteLocalModel` here, and the delete route
 * (`400` before it starts looking at roots). Duplicating it is how the traversal guard and its check
 * drift apart.
 */
export function isSafeModelFileName(fileName: string): boolean {
  return Boolean(fileName) && !fileName.includes('/') && !fileName.includes('\\') && !fileName.includes('..');
}

export class ModelDownloadManager extends EventEmitter {
  /** Explicit root override (from the `configDir` option); unset uses the resolved root. */
  private readonly modelsRootOverride: string | undefined;
  private readonly fetchImpl: DownloadFetch;
  private readonly maxConcurrent: number;
  private readonly now: () => string;
  private readonly active = new Map<string, AbortController>();
  private readonly intents = new Map<string, AbortIntent>();
  private readonly lastEmitAt = new Map<string, number>();
  private queue: ModelDownloadJob[] = [];

  constructor(options: ModelDownloadManagerOptions = {}) {
    super();
    this.modelsRootOverride = options.configDir ? join(options.configDir, 'models') : undefined;
    this.fetchImpl = options.fetchImpl ?? nodeHfFetch;
    this.maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  modelsDir(modality: Modality): string {
    // Resolved per call so a `modelsDir` setting change applies to the next
    // download without restarting the server. `configDir` stays supported as an
    // explicit override for tests and embedders.
    return join(this.modelsRootOverride ?? modelsRoot(), modality);
  }

  /**
   * On-disk target for a download job. Text GGUFs land flat in
   * `models/<modality>/`; transformers.js audio repos preserve their repo
   * layout under `models/audio/<repoName>/` (the adapter scans for a
   * `config.json` at each model directory root).
   */
  private targetPathForJob(job: ModelDownloadJob): string {
    const baseDir = this.modelsDir(job.modality);
    if (job.targetRuntime !== 'transformers') {
      return join(baseDir, basename(job.fileName));
    }
    const repoDir = join(baseDir, repoModelDirName(job.repoId));
    const parts = job.fileId.split('/').filter((part) => part && part !== '.' && part !== '..');
    return join(repoDir, ...parts);
  }

  /** Local files on disk: { modality, fileName, size, path }. */
  /**
   * True when the user's own models root holds a file (or audio repo directory) by that name.
   *
   * The Models panel lists exactly this root, so this is the question a delete has to ask first:
   * a name present here is the user's copy even when the bundle ships one of the same name, and
   * deleting it is theirs to do. `false` for an unsafe name — see `isSafeModelFileName`.
   */
  hasLocalModel(modality: Modality, fileName: string): boolean {
    if (!isSafeModelFileName(fileName)) return false;
    return existsSync(join(this.modelsDir(modality), fileName));
  }

  /**
   * Every model file the engines can load, **primary root first**, with the bundle's own files marked.
   *
   * `bundled: true` is what lets the panel say where a file came from: a name present in both roots is
   * listed once, as the user's copy (the engines shadow the bundled file with it), and a file only the
   * bundle ships is reported as bundled so the UI does not offer to delete something it cannot.
   */
  listLocalFiles(): Array<{ modality: Modality; fileName: string; size: number; path: string; bundled: boolean }> {
    const files: Array<{ modality: Modality; fileName: string; size: number; path: string; bundled: boolean }> = [];
    for (const modality of ['text', 'image', 'audio', 'video', '3d'] as Modality[]) {
      // The manager's own override comes first, then any bundle root beside it.
      const roots = [this.modelsDir(modality), ...modelsRootsFor(modality).slice(1)];
      const seen = new Set<string>();
      for (const [index, dir] of roots.entries()) {
        if (!existsSync(dir)) continue;
        for (const entry of readdirSync(dir)) {
          if (seen.has(entry)) continue;
          const path = join(dir, entry);
          try {
            const stats = statSync(path);
            if (!stats.isFile()) continue;
            seen.add(entry);
            files.push({ modality, fileName: entry, size: stats.size, path, bundled: index > 0 });
          } catch {
            // File vanished mid-scan; ignore.
          }
        }
      }
    }
    return files;
  }

  /** Deletes a downloaded model file (or audio repo directory). Path traversal-safe. */
  deleteLocalModel(modality: Modality, fileName: string): boolean {
    if (!isSafeModelFileName(fileName)) {
      throw new Error('Invalid file name');
    }
    const baseDir = this.modelsDir(modality);
    // Audio models are downloaded repo directories (transformers.js layout).
    if (modality === 'audio') {
      const dir = join(baseDir, fileName);
      if (existsSync(dir) && statSync(dir).isDirectory()) {
        rmSync(dir, { recursive: true, force: true });
        return true;
      }
    }
    const target = join(baseDir, fileName);
    if (!existsSync(target)) return false;
    unlinkSync(target);
    return true;
  }
  // ============================================
  // HuggingFace catalog
  // ============================================

  private hfHeaders(): Record<string, string> {
    const token =
      settingsRepository.get<string>('huggingface.token') ?? process.env.HUGGINGFACE_TOKEN ?? process.env.HF_TOKEN;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  /**
   * Validates a repoId of the form `owner/name` and returns it untouched.
   * HuggingFace treats the `/` as a real path separator: URL-encoding it as
   * `%2F` makes the API return HTTP 400.
   */
  private hfRepoPath(repoId: string): string {
    if (!repoId || !/^[^/\s\\]+\/[^/\s\\]+$/.test(repoId)) {
      throw new Error(`Invalid HuggingFace repo id: ${repoId}`);
    }
    return repoId;
  }

  async searchCatalog(query: string, modality?: Modality): Promise<CatalogModel[]> {
    // Audio catalogs use pipeline-tag search (ONNX/transformers.js repos are
    // not `library: gguf`, so the default text search would miss them). Speech
    // directions live under *separate* tags, so both are queried and merged —
    // without that, the text-to-speech side of the Audio panel could never get
    // a downloadable ONNX model.
    if (modality === 'audio') {
      const pages = await Promise.all(
        AUDIO_PIPELINE_TAGS.map(async ({ tag, defaultQuery }) =>
          toCatalogModels(
            await this.searchHubModels(
              new URLSearchParams({
                search: query || defaultQuery,
                pipeline_tag: tag,
                library: 'transformers.js',
                sort: 'downloads',
                direction: '-1',
                limit: '24',
              }),
            ),
            true,
          ),
        ),
      );
      return mergeCatalogPages(pages);
    }

    const models = toCatalogModels(
      await this.searchHubModels(
        new URLSearchParams({
          search: query || 'gguf',
          library: 'gguf',
          sort: 'downloads',
          direction: '-1',
          limit: '24',
        }),
      ),
      false,
    );
    return modality ? models.filter((model) => model.modality === modality) : models;
  }

  /** One HuggingFace model-search page (raw API entries). */
  private async searchHubModels(params: URLSearchParams): Promise<Array<Record<string, unknown>>> {
    const response = await this.fetchImpl(`${HF_API_BASE}/models?${params.toString()}`, {
      headers: this.hfHeaders(),
    });
    if (!response.ok) {
      throw new Error(`HuggingFace search failed: HTTP ${response.status}`);
    }
    return (await response.json()) as Array<Record<string, unknown>>;
  }

  async getRepoFiles(repoId: string, modality?: Modality): Promise<CatalogFile[]> {
    const isAudio = modality === 'audio';
    const url = `${HF_API_BASE}/models/${this.hfRepoPath(repoId)}/tree/main${isAudio ? '?recursive=true' : ''}`;
    const response = await this.fetchImpl(url, {
      headers: this.hfHeaders(),
    });
    if (!response.ok) {
      throw new Error(`Failed to list files for ${repoId}: HTTP ${response.status}`);
    }
    const entries = (await response.json()) as Array<{
      path: string;
      size?: number;
      lfs?: { size?: number } | null;
    }>;
    return entries
      .filter((entry) => (isAudio ? isAudioRepoFile(entry.path) : entry.path.toLowerCase().endsWith('.gguf')))
      .map((entry) => ({
        path: entry.path,
        fileName: basename(entry.path),
        size: entry.lfs?.size ?? entry.size ?? 0,
        ...defined('quantization', isAudio ? undefined : quantizationForFileName(entry.path)),
      }));
  }

  // ============================================
  // Download jobs
  // ============================================

  listDownloads(): ModelDownloadJob[] {
    return [...downloadRepository.list()].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  getDownload(id: string): ModelDownloadJob | undefined {
    return downloadRepository.list().find((job) => job.id === id);
  }

  async startDownload(request: StartDownloadRequest): Promise<ModelDownloadJob> {
    const existing = this.listDownloads().find(
      (job) =>
        job.source === request.source &&
        job.repoId === request.repoId &&
        job.fileId === request.fileId &&
        ['queued', 'downloading', 'paused'].includes(job.status),
    );
    if (existing) return existing;

    const stamp = this.now();
    const job: ModelDownloadJob = {
      id: crypto.randomUUID(),
      source: request.source,
      repoId: request.repoId,
      fileId: request.fileId,
      fileName: request.fileName,
      modality: request.modality,
      // Audio downloads feed the built-in transformers.js engine; text GGUF
      // feeds llama.cpp; Ollama registry pulls stay owned by Ollama.
      targetRuntime:
        request.source === 'ollama-registry' ? 'ollama' : request.modality === 'audio' ? 'transformers' : 'llama-cpp',
      bytesTotal: request.size ?? 0,
      bytesDone: 0,
      speedBps: 0,
      status: 'queued',
      createdAt: stamp,
      updatedAt: stamp,
    };
    this.persistNew(job);
    this.emitEvent(job, 'download_progress');
    this.enqueue(job);
    return job;
  }

  pauseDownload(id: string): boolean {
    const job = this.getDownload(id);
    if (!job || !['queued', 'downloading'].includes(job.status)) return false;
    const controller = this.active.get(id);
    if (controller) {
      this.intents.set(id, 'pause');
      controller.abort();
    } else {
      // Still queued — mark paused directly and drop from the queue.
      this.queue = this.queue.filter((entry) => entry.id !== id);
      this.updateJob(job, { status: 'paused' });
      this.emitEvent(job, 'download_progress');
    }
    return true;
  }

  resumeDownload(id: string): boolean {
    const job = this.getDownload(id);
    if (!job || job.status !== 'paused') return false;
    // The previous failure no longer applies. Deleting the key locally is not
    // enough: the repository *merges* patches, so an absent key comes straight back
    // from the stored row. An explicit `undefined` is what clears it, because the
    // row is written as JSON and `JSON.stringify` drops undefined values.
    this.updateJob(job, { status: 'queued', error: undefined });
    this.emitEvent(job, 'download_progress');
    this.enqueue(job);
    return true;
  }

  cancelDownload(id: string): boolean {
    const job = this.getDownload(id);
    if (!job || ['completed', 'cancelled'].includes(job.status)) return false;
    const controller = this.active.get(id);
    if (controller) {
      this.intents.set(id, 'cancel');
      controller.abort();
      return true;
    }
    this.queue = this.queue.filter((entry) => entry.id !== id);
    this.removePartialFile(job);
    this.updateJob(job, { status: 'cancelled', speedBps: 0 });
    this.emitEvent(job, 'download_progress');
    return true;
  }

  /**
   * Forget a finished job's record.
   *
   * Deliberately *not* destructive: the file on disk is left alone, because
   * "clear the list" and "delete my weights" are different intentions (the
   * latter is `deleteLocalModel`). A job still queued, running or paused is
   * refused — cancelling is the action that one needs.
   */
  removeDownload(id: string): boolean {
    const job = this.getDownload(id);
    if (!job || ['queued', 'downloading', 'paused'].includes(job.status)) return false;
    return downloadRepository.remove(id);
  }

  /**
   * Delete what a finished job put on disk.
   *
   * Audio downloads are repo *directories* (the transformers.js layout), so the
   * target is the repo's directory name rather than the file the job tracked —
   * deleting `config.json` out of a repo directory would remove nothing. An Ollama
   * pull owns nothing here (Ollama keeps its blobs in its own store), and an
   * unfinished job owns a partial file, which `cancelDownload` is for.
   */
  deleteJobOutput(id: string): boolean {
    const job = this.getDownload(id);
    if (!job || job.status !== 'completed') return false;
    if (job.source === 'ollama-registry') return false;
    const target = job.modality === 'audio' ? repoModelDirName(job.repoId) : basename(job.fileName);
    return this.deleteLocalModel(job.modality, target);
  }

  /** On startup: jobs interrupted by a server restart become paused and resumable. */
  resumeInterruptedDownloads(): void {
    for (const job of this.listDownloads()) {
      if (['queued', 'downloading'].includes(job.status)) {
        this.updateJob(job, { status: 'paused', speedBps: 0 });
      }
    }
  }
  // ============================================
  // Internals
  // ============================================

  private persistNew(job: ModelDownloadJob): void {
    downloadRepository.add({ ...job });
  }

  private updateJob(job: ModelDownloadJob, patch: Patch<ModelDownloadJob>): ModelDownloadJob {
    // The patch is a `Patch`, not a `Partial`, because clearing a key needs an
    // explicit `undefined` -- see `resumeDownload`. That widens every property to
    // `| undefined` at the type level even though a caller only supplies the keys it
    // means to change, so the result needs asserting back to the job shape.
    const updated = { ...job, ...patch, updatedAt: this.now() } as ModelDownloadJob;
    const result = downloadRepository.update(job.id, updated);
    if (!result) {
      downloadRepository.add({ ...updated });
    }
    Object.assign(job, updated);
    return job;
  }

  private emitEvent(job: ModelDownloadJob, type: DownloadServerEvent['type']): void {
    const event = { type, payload: { ...job } } as DownloadServerEvent;
    this.emit('event', event);
  }

  private emitProgressThrottled(job: ModelDownloadJob): void {
    const last = this.lastEmitAt.get(job.id) ?? 0;
    if (Date.now() - last < PROGRESS_EMIT_INTERVAL_MS) return;
    this.lastEmitAt.set(job.id, Date.now());
    this.emitEvent(job, 'download_progress');
  }

  private removePartialFile(job: ModelDownloadJob): void {
    if (job.source !== 'huggingface') return;
    const target = this.targetPathForJob(job);
    if (existsSync(target)) {
      try {
        unlinkSync(target);
      } catch {
        // Best-effort cleanup.
      }
    }
  }

  private enqueue(job: ModelDownloadJob): void {
    this.queue.push(job);
    this.pump();
  }

  private pump(): void {
    while (this.active.size < this.maxConcurrent && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      void this.runJob(job).catch((error) => {
        log.error({ err: error }, `Download ${job.id} failed unexpectedly:`);
      });
    }
  }

  private async runJob(job: ModelDownloadJob): Promise<void> {
    const controller = new AbortController();
    this.active.set(job.id, controller);
    // A fresh attempt has no error to report yet; the spread in `updateJob` would
    // otherwise carry the previous one over.
    delete job.error;
    this.updateJob(job, { status: 'downloading' });
    this.emitEvent(job, 'download_progress');
    try {
      if (job.source === 'ollama-registry') {
        await this.runOllamaPull(job, controller.signal);
      } else {
        await this.runHttpDownload(job, controller.signal);
      }
      this.lastEmitAt.delete(job.id);
      this.updateJob(job, { status: 'completed', speedBps: 0 });
      this.emitEvent(job, 'download_complete');
    } catch (error) {
      const intent = this.intents.get(job.id);
      if (intent === 'pause') {
        this.updateJob(job, { status: 'paused', speedBps: 0 });
        this.emitEvent(job, 'download_progress');
      } else if (intent === 'cancel') {
        this.removePartialFile(job);
        this.updateJob(job, { status: 'cancelled', speedBps: 0 });
        this.emitEvent(job, 'download_progress');
      } else {
        this.updateJob(job, { status: 'error', speedBps: 0, error: toError(error) });
        this.emitEvent(job, 'download_error');
      }
    } finally {
      this.active.delete(job.id);
      this.intents.delete(job.id);
      this.pump();
    }
  }

  private async runHttpDownload(job: ModelDownloadJob, signal: AbortSignal): Promise<void> {
    const target = this.targetPathForJob(job);
    const dir = dirname(target);
    mkdirSync(dir, { recursive: true });
    let done = existsSync(target) ? statSync(target).size : 0;

    const url = `${HF_RESOLVE_BASE}/${this.hfRepoPath(job.repoId)}/resolve/main/${job.fileId
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    const response = await this.fetchImpl(url, {
      headers: {
        ...this.hfHeaders(),
        ...(done > 0 ? { Range: `bytes=${done}-` } : {}),
      },
      signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `HuggingFace returned HTTP ${response.status} — the repo may be gated. Add a HuggingFace token in Settings (huggingface.token).`,
      );
    }
    if (!response.ok && response.status !== 206) {
      throw new Error(`Download failed: HTTP ${response.status}`);
    }
    // Server ignored the Range request and sent the full body — start over.
    if (response.status === 200) done = 0;

    const contentLength = Number(response.headers.get('content-length') ?? 0);
    const bytesTotal = contentLength > 0 ? contentLength + done : job.bytesTotal;
    if (bytesTotal > 0) this.updateJob(job, { bytesTotal });

    if (!response.body) throw new Error('Download failed: empty response body');

    const fileStream = createWriteStream(target, { flags: done > 0 ? 'a' : 'w' });
    let lastBytes = done;
    let lastTime = Date.now();

    const reader = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
    const onAbort = () => {
      reader.destroy();
      fileStream.destroy();
    };
    if (signal.aborted) onAbort();
    signal.addEventListener('abort', onAbort, { once: true });

    await new Promise<void>((resolve, reject) => {
      reader.on('data', (chunk: Buffer) => {
        done += chunk.length;
        const currentTime = Date.now();
        if (currentTime - lastTime >= PROGRESS_EMIT_INTERVAL_MS) {
          const speedBps = Math.round(((done - lastBytes) * 1000) / (currentTime - lastTime));
          lastBytes = done;
          lastTime = currentTime;
          this.updateJob(job, { bytesDone: done, speedBps });
          this.emitProgressThrottled(job);
        }
      });
      reader.on('error', reject);
      fileStream.on('error', reject);
      fileStream.on('finish', () => resolve());
      reader.pipe(fileStream);
    });

    this.updateJob(job, {
      bytesDone: done,
      bytesTotal: bytesTotal || done,
      localPath: target,
    });
  }

  private async runOllamaPull(job: ModelDownloadJob, signal: AbortSignal): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('ollama', ['pull', job.repoId], { shell: true });
      let buffer = '';
      const onAbort = () => child.kill();
      signal.addEventListener('abort', onAbort, { once: true });

      const handleChunk = (chunk: Buffer | string): void => {
        buffer += chunk.toString();
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        const text = lines.join('\n');
        const patch: Partial<ModelDownloadJob> = {};
        const percentMatch = text.match(/(\d+(?:\.\d+)?)\s*%/);
        const sizeMatch = text.match(/([\d.]+)\s*(GB|MB|kB)\s*\/\s*([\d.]+)\s*(GB|MB|kB)/i);
        const unitBytes: Record<string, number> = { gb: 1024 ** 3, mb: 1024 ** 2, kb: 1024 };
        if (sizeMatch) {
          const unit = (u: string) => unitBytes[u.toLowerCase()] ?? 1;
          patch.bytesDone = Number(sizeMatch[1]) * unit(sizeMatch[2] ?? '');
          patch.bytesTotal = Number(sizeMatch[3]) * unit(sizeMatch[4] ?? '');
          patch.progressPercent = Math.min(100, (patch.bytesDone / patch.bytesTotal) * 100);
        } else if (percentMatch) {
          patch.progressPercent = Number(percentMatch[1]);
        }
        if (Object.keys(patch).length > 0) {
          this.updateJob(job, patch);
          this.emitProgressThrottled(job);
        }
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);
      child.on('error', (error) => {
        reject(new Error(`Failed to run "ollama pull": ${toError(error)}`));
      });
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(`"ollama pull ${job.repoId}" exited with code ${code}. Is the Ollama CLI installed and in PATH?`),
          );
        }
      });
    });
  }
}

/** Shared singleton used by API routes and the WebSocket broadcaster. */
export const modelDownloadManager = new ModelDownloadManager();
