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
    // WASM backend init), and `loadModel` is what the UI's Load button calls.
    // First use then responds immediately instead of appearing to hang.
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
  ): Promise<TransformersPipelineLike> {
    const cacheKey = `${task}:${modelId}`;
    const cached = this._pipelines.get(cacheKey);
    if (cached) return cached;
    const localPath = resolve(this.modelsDir, modelId);
    if (!existsSync(join(localPath, 'config.json'))) {
      throw new Error(
        `Model files not found for '${modelId}' — download it in Models → Catalog first`,
      );
    }
    const mod = await this.module();
    // Weights were downloaded by the Models panel, so load strictly from disk
    // (`local_files_only`) — a hub round-trip would fail offline and silently
    // change which weights are used.
    const pipe = await mod.pipeline(task, localPath, {
      dtype: 'q8',
      local_files_only: true,
      device: 'wasm',
    });
    this._pipelines.set(cacheKey, pipe);
    this._activeModelId = modelId;
    return pipe;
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
    const pipe = await this.pipelineFor(modelId, 'text-to-speech');
    const result = (await pipe(text, {})) as {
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
