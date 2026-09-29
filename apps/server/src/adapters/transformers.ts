import { join, resolve, basename } from 'path';
import { homedir } from 'os';
import { readFileSync, readdirSync, existsSync } from 'fs';
import type {
  AudioModel,
  AudioParams,
  Model,
  Modality,
  RuntimeStatus,
} from '@lofiaistudio/shared';
import { BaseRuntimeAdapter, type AudioAdapter } from './base.js';
import {
  TARGET_SAMPLE_RATE,
  audioDataToBuffer,
  classifyModelDir,
  decodeWav,
  encodeWav,
  resampleTo,
} from './wav.js';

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

function defaultModelsDir(): string {
  const configDir =
    process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(homedir(), '.lofiaistudio');
  return join(configDir, 'models', 'audio');
}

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
      return process.arch === 'x64'
        ? ['cuda', 'webgpu', 'cpu']
        : ['webgpu', 'cpu'];
    default:
      return ['webgpu', 'cpu'];
  }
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
  console.warn(
    `[transformers] Ignoring LOFIAISTUDIO_AUDIO_DEVICE="${configured}" — onnxruntime-node cannot run it on this platform ` +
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
  console.warn(
    `[transformers] Ignoring requested device "${requested}" — onnxruntime-node cannot run it on this platform ` +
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

interface TransformersModuleLike {
  pipeline(
    task: string,
    model: string,
    options?: Record<string, unknown>,
  ): Promise<TransformersPipelineLike>;
}

/** Map our `stt`/`tts` model kind to a transformers.js pipeline task. */
function taskForType(
  kind: 'stt' | 'tts',
): 'automatic-speech-recognition' | 'text-to-speech' {
  return kind === 'stt' ? 'automatic-speech-recognition' : 'text-to-speech';
}

export class TransformersAudioAdapter
  extends BaseRuntimeAdapter
  implements AudioAdapter
{
  readonly type = 'transformers' as const;
  private readonly modelsDir: string;
  private _activeModelId: string | null = null;
  /** Model currently being loaded (drives `status: 'loading'` in listings). */
  private _loadingModelId: string | null = null;
  private _module: TransformersModuleLike | null = null;
  private _pipelines = new Map<string, TransformersPipelineLike>();
  /** ONNX device for this process when a request does not name one. */
  private _device: string | null = null;
  /**
   * Devices onnxruntime rejected for this process. Requests for them go
   * straight to CPU, so an unusable accelerator costs one failed load, not one
   * per request.
   */
  private _unusableDevices = new Set<string>();

  constructor(modelsDir?: string) {
    // No external endpoint; the model files live on this machine.
    super('built-in: transformers.js');
    this.modelsDir = modelsDir ?? defaultModelsDir();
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
      console.error('TransformersAudioAdapter connect failed:', error);
      this._connected = false;
      return false;
    }
  }

  async disconnect(): Promise<void> {
    this._pipelines.clear();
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
   * is one downloaded model (transformers.js repo layout, sub-dirs preserved).
   */
  async getModels(): Promise<Model[]> {
    if (!existsSync(this.modelsDir)) {
      this._models = [];
      return this._models;
    }
    const models: AudioModel[] = [];
    for (const entry of readdirSync(this.modelsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(this.modelsDir, entry.name);
      const configPath = join(dir, 'config.json');
      if (!existsSync(configPath)) continue;
      let kind: 'stt' | 'tts' | undefined;
      try {
        kind = classifyModelDir(readFileSync(configPath, 'utf-8'));
      } catch {
        kind = undefined;
      }
      if (!kind) continue;
      models.push({
        id: entry.name,
        name: entry.name,
        modality: 'audio',
        type: kind,
        status: this._activeModelId === entry.name ? 'loaded' : this._loadingModelId === entry.name ? 'loading' : 'unloaded',
        runtime: this.type,
        languages: kind === 'stt' ? ['auto', 'en'] : undefined,
        source: 'huggingface',
        localPath: dir,
        metadata: { engine: 'transformers.js' },
      });
    }
    this._models = models;
    return this._models;
  }

  async loadModel(modelId: string): Promise<boolean> {
    const model = (await this.getModels()).find(
      (entry) => entry.id === modelId,
    );
    if (!model) return false;

    // Create the pipeline eagerly: it is the expensive part (ONNX weights +
    // session init on the resolved device), and `loadModel` is what the UI's
    // Load button calls. First use then responds immediately instead of
    // appearing to hang.
    this._activeModelId = modelId;
    this._loadingModelId = modelId;
    this.emitModelStatus({ runtime: this.type, modelId, state: 'loading' });
    try {
      await this.pipelineFor(modelId, taskForType(model.type as 'stt' | 'tts'));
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
      this._module =
        (await import('@huggingface/transformers')) as unknown as TransformersModuleLike;
    }
    return this._module;
  }

  private async pipelineFor(
    modelId: string,
    task: 'automatic-speech-recognition' | 'text-to-speech',
    requestedDevice?: string,
  ): Promise<TransformersPipelineLike> {
    const device = this.deviceForRequest(requestedDevice);
    const cacheKey = `${task}:${device}:${modelId}`;
    const cached = this._pipelines.get(cacheKey);
    if (cached) return cached;
    const localPath = resolve(this.modelsDir, modelId);
    if (!existsSync(join(localPath, 'config.json'))) {
      throw new Error(
        `Model files not found for '${modelId}' — download it in Models → Catalog first`,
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
    task: 'automatic-speech-recognition' | 'text-to-speech',
    localPath: string,
    modelId: string,
    device: string,
  ): Promise<{ pipe: TransformersPipelineLike; device: string }> {
    const startedAt = Date.now();
    try {
      const pipe = await mod.pipeline(task, localPath, pipelineOptions(device));
      console.log(
        `[transformers] '${modelId}' ${task} ready in ${Date.now() - startedAt}ms (device=${device}, dtype=q8)`,
      );
      return { pipe, device };
    } catch (error) {
      if (device === 'cpu' || !isDeviceError(error)) throw error;
      console.warn(
        `[transformers] device '${device}' unusable (${errorMessage(error)}) — retrying '${modelId}' on cpu`,
      );
      this._unusableDevices.add(device);
      this._device = 'cpu';
      // Rebuilt from scratch so the failed device's execution providers are not
      // carried into the CPU session.
      const pipe = await mod.pipeline(task, localPath, pipelineOptions('cpu'));
      return { pipe, device: 'cpu' };
    }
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

  async transcribe(
    modelId: string,
    audioData: string,
    params: AudioParams,
  ): Promise<{ text: string; duration: number }> {
    const decoded = decodeWav(audioDataToBuffer(audioData));
    const samples = resampleTo(
      decoded.samples,
      decoded.sampleRate,
      TARGET_SAMPLE_RATE,
    );
    const duration = samples.length / TARGET_SAMPLE_RATE;

    const pipe = await this.pipelineFor(
      modelId,
      'automatic-speech-recognition',
      params.device,
    );
    const options: Record<string, unknown> = { return_timestamps: false };
    const language =
      params.language && params.language !== 'auto'
        ? params.language
        : undefined;
    if (language) options.language = language;
    if (params.translate) options.task = 'translate';

    const result = (await pipe(samples, options)) as { text?: string };
    return { text: String(result.text ?? '').trim(), duration };
  }

  async synthesize(
    modelId: string,
    text: string,
    params: AudioParams,
  ): Promise<{ audioFile: string; duration: number }> {
    const pipe = await this.pipelineFor(modelId, 'text-to-speech', params.device);
    // Voice-capable families (SpeechT5, Supertonic, …) read a speaker embedding
    // from this option — a repo file path or URL; VITS-family models ignore it.
    const options: Record<string, unknown> = {};
    if (params.voice?.trim()) options.speaker_embeddings = params.voice.trim();
    const result = (await pipe(text, options)) as {
      audio?: Float32Array;
      sampling_rate?: number;
    };
    if (!result?.audio) throw new Error('TTS pipeline returned no audio');

    const sampleRate = result.sampling_rate ?? 24000;
    let samples =
      result.audio instanceof Float32Array
        ? result.audio
        : new Float32Array(result.audio);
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

  /** Downloaded repo directories live under `models/audio/<repoName>/...`. */
  static repoModelDir(modelsAudioDir: string, repoId: string): string {
    const repoName = basename(repoId).replace(/[^a-zA-Z0-9._-]/g, '_');
    return join(modelsAudioDir, repoName);
  }
}
