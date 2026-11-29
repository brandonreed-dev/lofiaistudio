import { join, resolve, basename, dirname } from 'path';
import { readFileSync, readdirSync, existsSync, type Dirent } from 'fs';
import type { AudioModel, AudioParams, Model, Modality, RuntimeStatus, TextModel } from '@lofiaistudio/shared';
import { defined, KOKORO_MODEL_TYPE } from '@lofiaistudio/shared';
import { BaseRuntimeAdapter, type EmbedCapableAdapter, type SttAdapter, type TtsAdapter } from './base.js';
import { defaultModelsDir } from '../services/paths.js';
import {
  TARGET_SAMPLE_RATE,
  audioDataToBuffer,
  classifyModelDir,
  decodeWav,
  encodeWav,
  modelTypeOf,
  resampleTo,
} from './wav.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('transformers');

/**
 * The built-in, LoFi-managed local audio engine (zero-setup inference).
 *
 * Runs ONNX speech models downloaded through the Models panel (stored under
 * `<configDir>/models/audio/<repo>/`) using transformers.js, so no external
 * wrapper service (Qwen3 audio etc.) is required for speech-to-text or
 * text-to-speech.
 *
 * `@huggingface/transformers` is imported lazily — it ships onnxruntime and
 * can be slow/heavy to load, and tests shouldn't have to touch it.
 */

/**
 * ONNX execution providers `onnxruntime-node` exposes on this platform, most
 * capable first.
 *
 * There is deliberately no `wasm` entry: that provider only ships in the
 * browser build (`onnxruntime-web`), so asking for it here fails every session
 * with `Unsupported device: "wasm". Should be one of: dml, webgpu, cpu.`
 */
function nodeDevices(): string[] {
  switch (process.platform) {
    case 'win32': // Windows x64/arm64 → DirectML
      return ['dml', 'webgpu', 'cpu'];
    case 'darwin': // macOS x64/arm64 → CoreML
      return ['coreml', 'webgpu', 'cpu'];
    case 'linux':
      return process.arch === 'x64' ? ['cuda', 'webgpu', 'cpu'] : ['webgpu', 'cpu'];
    default:
      return ['webgpu', 'cpu'];
  }
}

/**
 * True when `dir` holds at least one `.onnx` file, two levels deep.
 *
 * `onnx/model.onnx` is the transformers.js layout, but quantized variants
 * (`onnx/model_q4.onnx`) and the occasional nested variant folder both occur, so
 * the walk is a shallow recursion rather than a single `existsSync`.
 *
 * A *config-only* directory is not a usable model: transformers.js needs the
 * weights, and the Catalog happily lists a repo's config/tokenizer files even when
 * it ships none (safetensors-only checkpoints, the external Qwen3 audio runtimes'
 * repos). Requiring the weights is what keeps a name that can only fail to load out
 * of the Audio panel's picker.
 */
function hasOnnxWeights(dir: string, depth = 2): boolean {
  if (depth < 0) return false;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.onnx')) return true;
    if (entry.isDirectory() && hasOnnxWeights(join(dir, entry.name), depth - 1)) return true;
  }
  return false;
}

/**
 * Compute device for ONNX sessions in the server process.
 *
 * `cpu` is the only provider `onnxruntime-node` compiles on every platform, so
 * it is the default — accelerators stay opt-in, per request through the audio
 * panel's Compute Device parameter or process-wide through
 * `LOFIAISTUDIO_AUDIO_DEVICE` (`cpu`, `dml`, `cuda`, `coreml`, `webgpu`,
 * `auto` or `gpu`). Anything onnxruntime cannot run here (notably the
 * browser-only `wasm`) is ignored with a warning instead of failing the
 * request, so a stale value never breaks transcription/synthesis again.
 */
function defaultDevice(): string {
  const configured = process.env.LOFIAISTUDIO_AUDIO_DEVICE?.trim().toLowerCase();
  if (!configured) return 'cpu';
  if (configured === 'auto' || configured === 'gpu') return configured;
  if (nodeDevices().includes(configured)) return configured;
  log.warn(
    `Ignoring LOFIAISTUDIO_AUDIO_DEVICE="${configured}" — onnxruntime-node cannot run it on this platform ` +
      `(supported: auto, gpu, ${nodeDevices().join(', ')}); using cpu`,
  );
  return 'cpu';
}

/**
 * Validate the device one request asked for (`AudioParams.device`).
 *
 * `auto`/`gpu` are transformers.js selectors, and a concrete name must be one
 * `onnxruntime-node` exposes on this platform. Anything else (including the
 * browser-only `wasm`) returns `cpu` with a warning rather than failing the
 * request. `undefined` means "no preference" — the process default applies.
 */
function normalizeDevice(requested: string | undefined): string | undefined {
  const value = requested?.trim().toLowerCase();
  if (!value) return undefined;
  if (value === 'auto' || value === 'gpu') return value;
  if (nodeDevices().includes(value)) return value;
  log.warn(
    `Ignoring requested device "${requested}" — onnxruntime-node cannot run it on this platform ` +
      `(supported: auto, gpu, ${nodeDevices().join(', ')}); using cpu`,
  );
  return 'cpu';
}

/**
 * Explicit ONNX execution-provider list for a resolved device, or `undefined`
 * to let transformers.js decide (plain CPU requests).
 *
 * The list is pinned for accelerator requests because the library's own `gpu`
 * list omits the CPU EP (DirectML then refuses the session with "DML EP can only
 * be used with CPU EPs") and its `auto` list interleaves WebGPU between DML and
 * CPU, which DirectML rejects the same way. Keeping the accelerator first and
 * CPU last is accepted and lets onnxruntime fall back per node. Measured here
 * (Windows/DirectML, whisper-tiny, 10s clip): ~900ms on CPU vs ~180ms on DML.
 * Node's WebGPU provider measured far slower, so it is only used when it is the
 * platform's sole accelerator.
 */
function deviceExecutionProviders(device: string): string[] | undefined {
  const accelerators = nodeDevices().filter((entry) => entry !== 'cpu');
  const native = accelerators.filter((entry) => entry !== 'webgpu');
  const preferred = native.length > 0 ? native : accelerators;
  if (device === 'auto' || device === 'gpu') return [...preferred, 'cpu'];
  return accelerators.includes(device) ? [device, 'cpu'] : undefined;
}

/**
 * Pipeline/session options for one load.
 *
 * Weights were downloaded by the Models panel, so loading is strictly from disk
 * (`local_files_only`) — a hub round-trip would fail offline and silently change
 * which weights are used. Accelerator devices also pin the execution-provider
 * list (see {@link deviceExecutionProviders}).
 */
function pipelineOptions(device: string): Record<string, unknown> {
  const executionProviders = deviceExecutionProviders(device);
  return {
    dtype: 'q8',
    local_files_only: true,
    device,
    ...(executionProviders ? { session_options: { executionProviders } } : {}),
  };
}

/** Human-readable message for an unknown error value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Matches failures where onnxruntime cannot honour the requested compute
 * device — `Unsupported device: "…"`, an accelerator execution provider the
 * installed `onnxruntime-node` build was not compiled with, a provider list it
 * refuses ("DML EP can only be used with CPU EPs"), or a platform where no
 * requested backend is available.
 */
function isDeviceError(error: unknown): boolean {
  return /unsupported device|execution provider|no available backend|provider .*not (found|available)|ep can only be used/i.test(
    errorMessage(error),
  );
}

interface TransformersPipelineLike {
  (input: unknown, options?: Record<string, unknown>): Promise<unknown>;
  /** Optional in v4; disposed defensively on unload when present. */
  dispose?(): void;
}

/**
 * A transformers.js class as this adapter uses it.
 *
 * The member is `from_pretrained` because that is the library's own API — the
 * adapter does not get to rename it. A mapped key keeps the repo's camelCase
 * class-member rule out of a name the adapter does not own.
 */
type PretrainedClass<T> = {
  [K in 'from_pretrained']: (path: string, options?: Record<string, unknown>) => Promise<T>;
};

interface TransformersModuleLike {
  pipeline(task: string, model: string, options?: Record<string, unknown>): Promise<TransformersPipelineLike>;
  /**
   * Kokoro (`style_text_to_speech_2`) is run through these instead of `pipeline`:
   * the `text-to-audio` task's candidate classes are vits/musicgen/supertonic
   * (plus speecht5 for the spectrogram half), so asking the pipeline for one
   * fails with `Unsupported model type "style_text_to_speech_2" for task
   * "text-to-audio"`. The library exports the model class, and its own Kokoro
   * example drives it directly — which is what {@link TransformersAudioAdapter.synthesizeKokoro}
   * does.
   */
  AutoTokenizer?: PretrainedClass<KokoroTokenizer>;
  StyleTextToSpeech2Model?: PretrainedClass<KokoroModel>;
  Tensor?: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
}

/** Kokoro's `model_type` — the family this adapter runs by hand. */
const KOKORO_FAMILY = KOKORO_MODEL_TYPE;

/**
 * Pipeline families that read a speaker embedding.
 *
 * VITS/MMS and MusicGen ignore `speaker_embeddings`; SpeechT5 and Supertonic
 * require it. Passing the option to a family that does not use it is harmless in
 * the library today, but it is also how a stale Kokoro voice became a failed
 * fetch — so the adapter only sends it where it is meaningful.
 */
const VOICE_EMBEDDING_FAMILIES = new Set(['speecht5', 'supertonic']);
/** Kokoro's output rate. Its shipped config carries no `sampling_rate`. */
const KOKORO_SAMPLE_RATE = 24_000;
/** One style vector per token length, 256 floats wide. */
const KOKORO_STYLE_DIM = 256;

interface KokoroTokenizer {
  (text: string, options?: Record<string, unknown>): { input_ids: { dims: number[] } };
}

interface KokoroModel {
  (inputs: Record<string, unknown>): Promise<{ waveform?: { data: Float32Array } }>;
  /** The keys `_call` feeds to the ONNX session (`pick(model_kwargs, forward_params)`). */
  forward_params: string[];
}

/** A loaded Kokoro model: the tokenizer, the session, and its voice packs. */
interface KokoroRuntime {
  tokenizer: KokoroTokenizer;
  model: KokoroModel;
  tensor: (type: 'float32', data: Float32Array, dims: number[]) => unknown;
  dir: string;
  voices: string[];
  /** Voice packs read so far, by name — each is ~0.5 MB of float32. */
  packs: Map<string, Float32Array>;
}

/** Directories a TTS repo may use for its voice/speaker packs. */
const VOICE_DIRS = ['voices', 'spkemb', 'speaker_embeddings'] as const;

/** Voice names in any of the repo's voice directories, sorted and de-duplicated. */
export function listVoiceNames(dir: string): string[] {
  const names = new Set<string>();
  for (const sub of VOICE_DIRS) {
    const voiceDir = join(dir, sub);
    if (!existsSync(voiceDir)) continue;
    for (const entry of readdirSync(voiceDir)) {
      if (entry.toLowerCase().endsWith('.bin')) names.add(entry.replace(/\.bin$/i, ''));
    }
  }
  return [...names].sort();
}

/**
 * Absolute path to a repo's voice pack, whichever supported directory holds it.
 *
 * `voice` comes from a request, so only a plain file name is accepted: a path
 * separator or `..` could otherwise escape the model directory.
 */
export function voicePackPath(dir: string, voice: string): string | undefined {
  const name = voice.trim();
  if (!name || name !== basename(name) || name === '.' || name === '..') return undefined;
  for (const sub of VOICE_DIRS) {
    const path = join(dir, sub, `${name}.bin`);
    if (existsSync(path)) return path;
  }
  return undefined;
}

/**
 * The style vector for a token count: row `n` of the voice pack.
 *
 * A Kokoro voice pack holds one 256-float style per phoneme-sequence length (512
 * rows), and the model takes the row matching `input_ids`' length — the same
 * `ref_s = voice[len(tokens)]` the reference implementation uses.
 */
export function styleRowFor(pack: Float32Array, tokenCount: number): Float32Array {
  const rows = Math.floor(pack.length / KOKORO_STYLE_DIM);
  if (rows === 0) throw new Error('Voice pack is empty');
  const row = Math.min(Math.max(tokenCount, 0), rows - 1);
  return pack.subarray(row * KOKORO_STYLE_DIM, (row + 1) * KOKORO_STYLE_DIM);
}

/** The voice to speak with: the requested one when the model has it, else the first. */
export function pickVoice(voices: string[], requested?: string): string {
  const wanted = requested?.trim();
  if (wanted) {
    if (voices.includes(wanted)) return wanted;
    throw new Error(
      `Voice "${wanted}" is not available${voices.length > 0 ? ` (available: ${voices.join(', ')})` : ''}.`,
    );
  }
  if (voices.length === 0) throw new Error('This model ships no voice packs (expected voices/*.bin).');
  return voices[0]!;
}

/** Map our `stt`/`tts` model kind to a transformers.js pipeline task. */
/** transformers.js pipeline tasks this adapter can build. */
type PipelineTask = 'automatic-speech-recognition' | 'text-to-speech' | 'feature-extraction';

function taskForType(kind: 'stt' | 'tts'): PipelineTask {
  return kind === 'stt' ? 'automatic-speech-recognition' : 'text-to-speech';
}

export class TransformersAudioAdapter
  extends BaseRuntimeAdapter
  implements SttAdapter, TtsAdapter, EmbedCapableAdapter
{
  readonly type = 'transformers' as const;
  private readonly modelsDir: string;
  /**
   * Downloaded embedding encoders (`models/embeddings/<repo>/`).
   *
   * A sibling of the audio directory rather than a `Modality`: there is no
   * `embedding` modality in the shared type (the capability is `embedTexts`), so
   * these models are listed as text models with `type: 'embed'`. One class serves
   * both directories because a sentence encoder is the same pipeline machinery
   * (tokenizer + ONNX session) as an ASR model.
   */
  private readonly embeddingsDir: string;
  /**
   * Extra, **read-only** audio roots — the shipped `defaults/models/audio`.
   *
   * A second root rather than a copy: an ONNX repo is hundreds of megabytes, and linking one in
   * would either duplicate it or depend on symlink privileges. The primary root always wins on a
   * repo-name collision, so a downloaded copy shadows a bundled one.
   */
  private readonly extraModelsDirs: readonly string[];
  /** The same second root's embedding repos (`<root>/../embeddings`), derived as the primary is. */
  private readonly extraEmbeddingsDirs: readonly string[];
  private _activeModelId: string | null = null;
  /** Model currently being loaded (drives `status: 'loading'` in listings). */
  private _loadingModelId: string | null = null;
  private _module: TransformersModuleLike | null = null;
  private _pipelines = new Map<string, TransformersPipelineLike>();
  /**
   * Loaded Kokoro runtimes, keyed by device + model.
   *
   * These are not pipelines: see `TransformersModuleLike.AutoTokenizer` for why
   * Kokoro is driven through the model class directly.
   */
  private _kokoro = new Map<string, KokoroRuntime>();
  /** ONNX device for this process when a request does not name one. */
  private _device: string | null = null;
  /**
   * Devices onnxruntime rejected for this process. Requests for them go
   * straight to CPU, so an unusable accelerator costs one failed load, not one
   * per request.
   */
  private _unusableDevices = new Set<string>();

  constructor(modelsDir?: string, embeddingsDir?: string, extraModelsDirs: readonly string[] = []) {
    // No external endpoint; the model files live on this machine.
    super('built-in: transformers.js');
    this.modelsDir = modelsDir ?? defaultModelsDir('audio');
    // A caller that injects one directory (tests, embedders) gets both from it, so a
    // temporary root stays temporary: `models/audio` → `models/embeddings`.
    this.embeddingsDir =
      embeddingsDir ?? (modelsDir ? join(dirname(modelsDir), 'embeddings') : defaultModelsDir('embeddings'));
    this.extraModelsDirs = extraModelsDirs;
    // The bundled embeddings live beside the bundled audio, the same convention the primary uses.
    this.extraEmbeddingsDirs = extraModelsDirs.map((dir) => join(dirname(dir), 'embeddings'));
  }

  /** Every audio root, primary first. */
  private get audioRoots(): string[] {
    return [this.modelsDir, ...this.extraModelsDirs];
  }

  /** Every embedding root, primary first, without duplicates. */
  private get embeddingRoots(): string[] {
    return [...new Set([this.embeddingsDir, ...this.extraEmbeddingsDirs])];
  }

  getSupportedModalities(): Modality[] {
    return ['audio'];
  }

  async connect(): Promise<boolean> {
    try {
      await this.getModels();
      this._connected = true;
      return true;
    } catch (error) {
      log.error({ err: error }, 'TransformersAudioAdapter connect failed:');
      this._connected = false;
      return false;
    }
  }

  async disconnect(): Promise<void> {
    this._pipelines.clear();
    this._kokoro.clear();
    this._activeModelId = null;
    this._connected = false;
  }

  async getStatus(): Promise<RuntimeStatus> {
    const models = await this.getModels();
    return {
      type: this.type,
      connected: this._connected,
      endpoint: 'Built-in (transformers.js)',
      models,
    };
  }

  /**
   * Each direct sub-directory of `models/audio/` that contains a `config.json`
   * *and* ONNX weights is one downloaded model (transformers.js repo layout,
   * sub-dirs preserved).
   *
   * The weights are part of the check, not just the config: a repo with no ONNX
   * assets — a safetensors-only checkpoint, or one of the external Qwen3 audio
   * runtimes' repos — still yields a directory of config/tokenizer files, and
   * offering that as a model would put a name in the Audio panel's picker that can
   * only ever fail to load.
   */
  async getModels(): Promise<Model[]> {
    const models: Model[] = [...this.audioModels(), ...this.embeddingModels()];
    this._models = models;
    return this._models;
  }

  /**
   * Downloaded speech models: each direct sub-directory of `models/audio/` that
   * contains a `config.json` *and* ONNX weights (transformers.js repo layout,
   * sub-dirs preserved), classified as speech-to-text or text-to-speech.
   *
   * The weights are part of the check, not just the config: a repo with no ONNX
   * assets — a safetensors-only checkpoint, or one of the external Qwen3 audio
   * runtimes' repos — still yields a directory of config/tokenizer files, and
   * offering that as a model would put a name in the Audio panel's picker that can
   * only ever fail to load.
   */
  private audioModels(): AudioModel[] {
    const models: AudioModel[] = [];
    for (const { root, entry, bundled } of this.audioEntries()) {
      const dir = join(root, entry.name);
      const configPath = join(dir, 'config.json');
      if (!existsSync(configPath)) continue;
      if (!hasOnnxWeights(dir)) continue;
      let kind: 'stt' | 'tts' | 'embed' | undefined;
      let config = '';
      try {
        config = readFileSync(configPath, 'utf-8');
        kind = classifyModelDir(config);
      } catch {
        kind = undefined;
      }
      // An embedding encoder that was dropped in the audio folder is not an audio model;
      // it is skipped here and picked up by `embeddingModels()` only from its own folder.
      if (kind !== 'stt' && kind !== 'tts') continue;
      const family = modelTypeOf(config);
      // Voice-capable TTS families ship packs in voices/, spkemb/ or
      // speaker_embeddings/, so the panel can offer them. Families with none keep
      // the Voice control hidden.
      const voices = kind === 'tts' ? listVoiceNames(dir) : [];
      models.push({
        id: entry.name,
        name: entry.name,
        modality: 'audio',
        type: kind,
        status:
          this._activeModelId === entry.name ? 'loaded' : this._loadingModelId === entry.name ? 'loading' : 'unloaded',
        runtime: this.type,
        ...defined('languages', kind === 'stt' ? ['auto', 'en'] : undefined),
        ...defined('voices', voices.length > 0 ? voices : undefined),
        // Kokoro's config carries no `sampling_rate`; its rate is a property of the
        // architecture, and it is what the WAV header is written with.
        ...defined('sampleRate', family === KOKORO_FAMILY ? KOKORO_SAMPLE_RATE : undefined),
        source: 'huggingface',
        localPath: dir,
        ...(bundled ? { bundled: true } : {}),
        metadata: { engine: 'transformers.js', ...(family ? { family } : {}) },
      });
    }
    return models;
  }

  /**
   * Downloaded sentence-embedding encoders (`models/embeddings/<repo>/`).
   *
   * Listed as **text** models with `type: 'embed'`, not as audio: the vector picker
   * resolves capabilities through `embedTexts` and then filters `modality === 'text'`
   * (see `embeddingModels` in `vectorIndexer`), so this is the shape that makes an
   * installed encoder appear where it can be used. A directory with no ONNX weights or
   * no recognisable encoder architecture is skipped, exactly as for audio.
   */
  private embeddingModels(): TextModel[] {
    const models: TextModel[] = [];
    for (const { root, entry, bundled } of this.embeddingEntries()) {
      const dir = join(root, entry.name);
      if (!existsSync(join(dir, 'config.json'))) continue;
      if (!hasOnnxWeights(dir)) continue;
      let config = '';
      try {
        config = readFileSync(join(dir, 'config.json'), 'utf-8');
      } catch {
        continue;
      }
      // The repo name is part of the classification here: a BERT config alone does not
      // say whether the checkpoint was trained for retrieval.
      if (classifyModelDir(config, entry.name) !== 'embed') continue;
      const family = modelTypeOf(config);
      models.push({
        id: entry.name,
        name: entry.name,
        modality: 'text',
        type: 'embed',
        status:
          this._activeModelId === entry.name ? 'loaded' : this._loadingModelId === entry.name ? 'loading' : 'unloaded',
        runtime: this.type,
        source: 'huggingface',
        localPath: dir,
        ...(bundled ? { bundled: true } : {}),
        metadata: { engine: 'transformers.js', task: 'feature-extraction', ...(family ? { family } : {}) },
      });
    }
    return models;
  }

  async loadModel(modelId: string): Promise<boolean> {
    const model = (await this.getModels()).find((entry) => entry.id === modelId);
    if (!model) return false;

    this._activeModelId = modelId;
    this._loadingModelId = modelId;
    this.emitModelStatus({ runtime: this.type, modelId, state: 'loading' });
    try {
      if (model.type === 'embed') {
        // An embedding encoder: build its pipeline so the first index run responds
        // immediately, the same reason the audio path warms its pipeline here.
        await this.pipelineFor(modelId, 'feature-extraction');
      } else if (model.metadata?.family === KOKORO_FAMILY) {
        // No pipeline to warm: build the tokenizer + session so the first request
        // responds immediately, exactly as the eager pipeline does for the rest.
        await this.kokoroFor(modelId, this.deviceForRequest(undefined));
      } else {
        // Create the pipeline eagerly: it is the expensive part (ONNX weights +
        // session init on the resolved device), and `loadModel` is what the UI's
        // Load button calls. First use then responds immediately instead of
        // appearing to hang.
        await this.pipelineFor(modelId, taskForType(model.type as 'stt' | 'tts'));
      }
      this.emitModelStatus({ runtime: this.type, modelId, state: 'loaded' });
      return true;
    } catch (error) {
      this.emitModelStatus({
        runtime: this.type,
        modelId,
        state: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      this._loadingModelId = null;
    }
  }

  async unloadModel(modelId?: string): Promise<boolean> {
    if (!modelId || this._activeModelId === modelId) {
      // transformers.js pipelines have no guaranteed dispose in v4; dropping
      // the references lets onnxruntime sessions be collected.
      for (const pipe of this._pipelines.values()) {
        try {
          pipe.dispose?.();
        } catch {
          // Defensive: dispose is optional in v4.
        }
      }
      this._pipelines.clear();
      this._kokoro.clear();
      const previous = this._activeModelId;
      this._activeModelId = null;
      if (previous) {
        this.emitModelStatus({
          runtime: this.type,
          modelId: previous,
          state: 'unloaded',
        });
      }
    }
    return true;
  }

  private async module(): Promise<TransformersModuleLike> {
    if (!this._module) {
      this._module = (await import('@huggingface/transformers')) as unknown as TransformersModuleLike;
    }
    return this._module;
  }

  private async pipelineFor(
    modelId: string,
    task: PipelineTask,
    requestedDevice?: string,
  ): Promise<TransformersPipelineLike> {
    const device = this.deviceForRequest(requestedDevice);
    const cacheKey = `${task}:${device}:${modelId}`;
    const cached = this._pipelines.get(cacheKey);
    if (cached) return cached;
    const localPath = resolve(this.dirFor(task, modelId));
    if (!existsSync(join(localPath, 'config.json'))) {
      throw new Error(
        task === 'feature-extraction'
          ? `Embedding model files not found for '${modelId}' — put the repo under ${this.embeddingsDir} first`
          : `Model files not found for '${modelId}' — download it in Models → Catalog first`,
      );
    }
    const mod = await this.module();
    const loaded = await this.createPipeline(mod, task, localPath, modelId, device);
    // Cache under the device that actually served the load: after a CPU
    // fallback the session is reusable by every later request.
    this._pipelines.set(`${task}:${loaded.device}:${modelId}`, loaded.pipe);
    this._activeModelId = modelId;
    return loaded.pipe;
  }

  /**
   * Creates the ONNX pipeline for `localPath` on `device`.
   *
   * Weights were downloaded by the Models panel, so loading is strictly from
   * disk (`local_files_only`) — a hub round-trip would fail offline and
   * silently change which weights are used. When onnxruntime rejects the device
   * (an accelerator the installed build cannot run), the load is retried on CPU
   * and that device is remembered as unusable for the rest of the process.
   */
  private async createPipeline(
    mod: TransformersModuleLike,
    task: PipelineTask,
    localPath: string,
    modelId: string,
    device: string,
  ): Promise<{ pipe: TransformersPipelineLike; device: string }> {
    const startedAt = Date.now();
    try {
      const pipe = await mod.pipeline(task, localPath, pipelineOptions(device));
      log.info(`'${modelId}' ${task} ready in ${Date.now() - startedAt}ms (device=${device}, dtype=q8)`);
      return { pipe, device };
    } catch (error) {
      if (device === 'cpu' || !isDeviceError(error)) throw error;
      log.warn(`device '${device}' unusable (${errorMessage(error)}) — retrying '${modelId}' on cpu`);
      this._unusableDevices.add(device);
      this._device = 'cpu';
      // Rebuilt from scratch so the failed device's execution providers are not
      // carried into the CPU session.
      const pipe = await mod.pipeline(task, localPath, pipelineOptions('cpu'));
      return { pipe, device: 'cpu' };
    }
  }

  /** Where a task's weights live: audio repos and embedding repos are separate directories. */
  private dirFor(task: PipelineTask, modelId: string): string {
    const roots = task === 'feature-extraction' ? this.embeddingRoots : this.audioRoots;
    // Whichever root actually holds the repo — the primary first, so a downloaded copy wins.
    return roots.map((root) => join(root, modelId)).find((dir) => existsSync(dir)) ?? join(roots[0]!, modelId);
  }

  /** Every audio repo directory across the audio roots, primary first and name-deduped. */
  private audioEntries(): Array<{ root: string; entry: Dirent; bundled: boolean }> {
    return this.repoEntries(this.audioRoots);
  }

  /** Every embedding repo directory across the embedding roots, primary first and name-deduped. */
  private embeddingEntries(): Array<{ root: string; entry: Dirent; bundled: boolean }> {
    return this.repoEntries(this.embeddingRoots);
  }

  /** Candidate repo directories: directories only, first root wins on a name, sorted by root. */
  private repoEntries(roots: readonly string[]): Array<{ root: string; entry: Dirent; bundled: boolean }> {
    const out: Array<{ root: string; entry: Dirent; bundled: boolean }> = [];
    const seen = new Set<string>();
    for (const [index, root] of roots.entries()) {
      if (!existsSync(root)) continue;
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || seen.has(entry.name)) continue;
        seen.add(entry.name);
        // Past the first root is the shipped bundle — see `bundled` on `BaseModel`.
        out.push({ root, entry, bundled: index > 0 });
      }
    }
    return out;
  }

  /**
   * Sentence embeddings for `texts`, in order.
   *
   * `pooling: 'mean'` + `normalize: true` is the pair sentence-transformers checkpoints are
   * trained for, and it is what makes cosine similarity in the vector index comparable across
   * queries and documents. A model whose output is not a 2-D array of vectors is refused rather
   * than silently indexed as a flat array — that would poison every later similarity score.
   */
  async embedTexts(modelId: string, texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];
    signal?.throwIfAborted();

    const pipe = await this.pipelineFor(modelId, 'feature-extraction');
    signal?.throwIfAborted();

    const output = (await pipe(texts, { pooling: 'mean', normalize: true })) as {
      tolist?: () => unknown;
      dims?: number[];
    };
    signal?.throwIfAborted();

    // transformers.js returns a `Tensor`; `tolist()` is its documented conversion.
    const rows = typeof output?.tolist === 'function' ? output.tolist() : output;
    if (rows === null || typeof rows !== 'object') {
      throw new Error(`Embedding model '${modelId}' returned no vectors`);
    }
    const list = rows as unknown[];
    // A single input can come back as one vector rather than a list of them.
    const matrix = Array.isArray(list[0]) ? (list as number[][]) : [list as number[]];
    if (matrix.length !== texts.length || matrix.some((row) => !Array.isArray(row) || row.length === 0)) {
      throw new Error(`Embedding model '${modelId}' returned ${matrix.length} vector(s) for ${texts.length} input(s)`);
    }
    return matrix;
  }

  /**
   * Device for one load: the request's choice when it names a usable one, else
   * the process default (see {@link defaultDevice}).
   */
  private deviceForRequest(requested?: string): string {
    const resolved = normalizeDevice(requested) ?? this.processDevice();
    return this._unusableDevices.has(resolved) ? 'cpu' : resolved;
  }

  /** Process-wide default device: `LOFIAISTUDIO_AUDIO_DEVICE`, else cpu. */
  private processDevice(): string {
    this._device ??= defaultDevice();
    return this._device;
  }

  /**
   * Loads (and caches) the tokenizer + session for a Kokoro model.
   *
   * The `text-to-audio` pipeline cannot build this model — `style_text_to_speech_2`
   * is not among its candidate classes — so the pieces the pipeline would have
   * assembled are assembled here instead.
   */
  private async kokoroFor(modelId: string, device: string): Promise<KokoroRuntime> {
    const key = `kokoro:${device}:${modelId}`;
    const cached = this._kokoro.get(key);
    if (cached) return cached;

    const dir = resolve(this.dirFor('text-to-speech', modelId));
    const mod = await this.module();
    const { AutoTokenizer, StyleTextToSpeech2Model, Tensor } = mod;
    if (!AutoTokenizer || !StyleTextToSpeech2Model || !Tensor) {
      throw new Error(
        'This transformers.js build cannot run Kokoro models (AutoTokenizer / StyleTextToSpeech2Model / Tensor are missing).',
      );
    }

    const tokenizer = await AutoTokenizer.from_pretrained(dir, { local_files_only: true });
    const model = await StyleTextToSpeech2Model.from_pretrained(dir, pipelineOptions(device));
    // The base class feeds the session with `pick(model_kwargs, this.forward_params)`,
    // and this model's class body is empty — so its own inputs are dropped unless
    // they are declared. Without this the ONNX session fails with
    // "Missing the following inputs: style, speed".
    model.forward_params = ['input_ids', 'style', 'speed'];

    const runtime: KokoroRuntime = {
      tokenizer,
      model,
      tensor: (type, data, dims) => new Tensor(type, data, dims),
      dir,
      voices: listVoiceNames(dir),
      packs: new Map(),
    };
    this._kokoro.set(key, runtime);
    return runtime;
  }

  /** Reads a voice pack (cached: each is ~0.5 MB of float32). */
  private voicePack(runtime: KokoroRuntime, voice: string): Float32Array {
    const cached = runtime.packs.get(voice);
    if (cached) return cached;
    const path = voicePackPath(runtime.dir, voice);
    if (!path) throw new Error(`Voice "${voice}" is not available (no matching voice pack on disk).`);
    const bytes = Uint8Array.from(readFileSync(path));
    const pack = new Float32Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 4));
    runtime.packs.set(voice, pack);
    return pack;
  }

  /**
   * Reads a pipeline family's speaker-embedding file as float32 bytes.
   *
   * transformers.js accepts a `Float32Array` directly. Passing the bare voice
   * *name* made its `_prepare_speaker_embeddings` call `fetch('F1')`, which is
   * neither a URL nor a local path — the reason a model with one bundled voice
   * failed at synthesis instead of speaking with it.
   */
  private voiceEmbedding(modelId: string, voice: string): Float32Array | undefined {
    const dir = resolve(this.dirFor('text-to-speech', modelId));
    const path = voicePackPath(dir, voice);
    if (!path) return undefined;
    const bytes = Uint8Array.from(readFileSync(path));
    return new Float32Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 4));
  }

  /**
   * Kokoro synthesis: tokenize, pick the voice's style row for that token count,
   * run the model, and write a 24 kHz WAV.
   *
   * `speed` is the model's own parameter (pitch is preserved), not the resampling
   * the pipeline path uses.
   */
  private async synthesizeKokoro(
    modelId: string,
    text: string,
    params: AudioParams,
  ): Promise<{ audioFile: string; duration: number; voice: string }> {
    const device = this.deviceForRequest(params.device);
    const runtime = await this.kokoroFor(modelId, device);
    const voice = pickVoice(runtime.voices, params.voice);
    const tokens = runtime.tokenizer(text);
    const tokenCount = tokens.input_ids.dims[1] ?? 0;
    const speed = params.speed && params.speed > 0 ? params.speed : 1;
    const startedAt = Date.now();

    const output = await runtime.model({
      input_ids: tokens.input_ids,
      style: runtime.tensor('float32', styleRowFor(this.voicePack(runtime, voice), tokenCount), [1, KOKORO_STYLE_DIM]),
      speed: runtime.tensor('float32', Float32Array.of(speed), [1]),
    });
    const samples = output.waveform?.data;
    if (!samples?.length) throw new Error('Kokoro returned no audio');
    log.info(
      `'${modelId}' text-to-audio ready in ${Date.now() - startedAt}ms (device=${device}, voice=${voice}, ${tokenCount} tokens)`,
    );

    const wav = encodeWav(samples instanceof Float32Array ? samples : new Float32Array(samples), KOKORO_SAMPLE_RATE);
    return {
      audioFile: `data:audio/wav;base64,${wav.toString('base64')}`,
      duration: samples.length / KOKORO_SAMPLE_RATE,
      voice,
    };
  }

  async transcribe(
    modelId: string,
    audioData: string,
    params: AudioParams,
  ): Promise<{ text: string; duration: number }> {
    const decoded = decodeWav(audioDataToBuffer(audioData));
    const samples = resampleTo(decoded.samples, decoded.sampleRate, TARGET_SAMPLE_RATE);
    const duration = samples.length / TARGET_SAMPLE_RATE;

    const pipe = await this.pipelineFor(modelId, 'automatic-speech-recognition', params.device);
    const options: Record<string, unknown> = { return_timestamps: false };
    const language = params.language && params.language !== 'auto' ? params.language : undefined;
    if (language) options.language = language;
    if (params.translate) options.task = 'translate';

    const result = (await pipe(samples, options)) as { text?: string };
    return { text: String(result.text ?? '').trim(), duration };
  }

  async synthesize(
    modelId: string,
    text: string,
    params: AudioParams,
  ): Promise<{ audioFile: string; duration: number; voice?: string }> {
    // Kokoro is driven through the model class: the text-to-audio pipeline has no
    // candidate class for `style_text_to_speech_2` (see `kokoroFor`).
    if (this.familyOf(modelId) === KOKORO_FAMILY) return this.synthesizeKokoro(modelId, text, params);

    const pipe = await this.pipelineFor(modelId, 'text-to-speech', params.device);
    // SpeechT5 and Supertonic read a speaker embedding; VITS/MMS and MusicGen do
    // not. Resolve the model's own pack to bytes, and default to its first pack
    // when the request names none — a single-voice model must synthesize without
    // the caller having to know that it has a voice.
    const options: Record<string, unknown> = {};
    const family = this.familyOf(modelId);
    if (family && VOICE_EMBEDDING_FAMILIES.has(family)) {
      const dir = resolve(this.dirFor('text-to-speech', modelId));
      const voices = listVoiceNames(dir);
      const requestedVoice = params.voice?.trim();
      const chosen = requestedVoice && voices.includes(requestedVoice) ? requestedVoice : voices[0];
      if (!chosen) {
        throw new Error(`Model "${modelId}" needs a voice pack, but none was found (expected voices/*.bin).`);
      }
      const embedding = this.voiceEmbedding(modelId, chosen);
      if (!embedding) {
        throw new Error(`Voice "${chosen}" is not available for model "${modelId}".`);
      }
      options.speaker_embeddings = embedding;
    }
    const result = (await pipe(text, options)) as {
      audio?: Float32Array;
      sampling_rate?: number;
    };
    if (!result?.audio) throw new Error('TTS pipeline returned no audio');

    const sampleRate = result.sampling_rate ?? 24000;
    let samples = result.audio instanceof Float32Array ? result.audio : new Float32Array(result.audio);
    if (params.speed && params.speed > 0 && params.speed !== 1) {
      // Naive speed change via resampling (same convention as the Qwen3 wrapper's speed param).
      samples = resampleTo(samples, 1 / params.speed, 1);
    }
    const wav = encodeWav(samples, sampleRate);
    return {
      audioFile: `data:audio/wav;base64,${wav.toString('base64')}`,
      duration: samples.length / sampleRate,
    };
  }

  /** The model's `config.json` `model_type` — the family, e.g. `style_text_to_speech_2`. */
  private familyOf(modelId: string): string | undefined {
    try {
      return modelTypeOf(readFileSync(join(this.dirFor('text-to-speech', modelId), 'config.json'), 'utf-8'));
    } catch {
      return undefined;
    }
  }

  /** Downloaded repo directories live under `models/audio/<repoName>/...`. */
  static repoModelDir(modelsAudioDir: string, repoId: string): string {
    const repoName = basename(repoId).replace(/[^a-zA-Z0-9._-]/g, '_');
    return join(modelsAudioDir, repoName);
  }
}
