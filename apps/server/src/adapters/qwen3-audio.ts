import type { AudioModel, Model, Modality, RuntimeStatus } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { BaseRuntimeAdapter } from './base.js';
import { createLogger } from '../services/logger.js';

/** A model entry as the Qwen3 audio service reports it. */
export interface Qwen3ModelEntry {
  id: string;
  name?: string;
  languages?: string[];
  sampleRate?: number;
  metadata?: Record<string, unknown>;
}

/**
 * The service's catalog payload.
 *
 * Three shapes have accumulated over its life: `models` with a `type` per entry, the
 * older per-direction `sttModels`/`ttsModels`, and `voices` for TTS.
 */
export interface Qwen3AudioModelResponse {
  models?: Array<Qwen3ModelEntry & { type?: 'stt' | 'tts' }>;
  sttModels?: Qwen3ModelEntry[];
  ttsModels?: Qwen3ModelEntry[];
  voices?: Array<{
    id: string;
    name?: string;
    language?: string;
    sample_rate?: number;
    metadata?: Record<string, unknown>;
  }>;
}

/** Everything that actually differs between the speech-to-text and text-to-speech adapters. */
export interface Qwen3AudioConfig {
  /** Direction this adapter serves; also the `type` of every model it reports. */
  kind: 'stt' | 'tts';
  /** Logger scope, e.g. `qwen3-asr`. */
  logScope: string;
  /** Human label for log messages, e.g. `Qwen3 ASR`. */
  label: string;
  /** List to read when `models` carries no entry of this direction. */
  legacyListKey: 'sttModels' | 'ttsModels';
  /** Languages assumed for a model that declares none. */
  defaultLanguages: string[];
  /** Entry reported when the service answers with nothing usable. */
  fallbackModel: AudioModel;
}

/**
 * Shared behavior for the Qwen3 audio service pair.
 *
 * The two adapters are one HTTP service — `/health`, `/models`, and one generation
 * endpoint each — and their files were identical line for line apart from which
 * direction they filtered for, the `type`/`runtime` they stamped on models, and the
 * fallback entry. That is now the config; each subclass keeps only its generation call.
 */
export abstract class Qwen3AudioAdapterBase extends BaseRuntimeAdapter {
  protected readonly config: Qwen3AudioConfig;
  protected readonly log: ReturnType<typeof createLogger>;

  constructor(endpoint: string, config: Qwen3AudioConfig) {
    super(endpoint);
    this.config = config;
    this.log = createLogger(config.logScope);
  }

  getSupportedModalities(): Modality[] {
    return ['audio'];
  }

  async connect(): Promise<boolean> {
    try {
      const response = await fetch(`${this._endpoint}/health`);
      if (response.ok) {
        this._connected = true;
        await this.getModels();
        return true;
      }
    } catch (error) {
      this.log.error({ err: error }, `Failed to connect to ${this.config.label} service:`);
    }

    this._connected = false;
    return false;
  }

  async disconnect(): Promise<void> {
    this._connected = false;
    this._models = [];
  }

  async getStatus(): Promise<RuntimeStatus> {
    try {
      const response = await fetch(`${this._endpoint}/health`);
      if (response.ok) {
        return {
          type: this.type,
          connected: true,
          endpoint: this._endpoint,
          models: await this.getModels(),
        };
      }
    } catch (error) {
      this.log.error({ err: error }, `Failed to get ${this.config.label} status:`);
    }

    return {
      type: this.type,
      connected: false,
      endpoint: this._endpoint,
      models: [],
    };
  }

  async getModels(): Promise<Model[]> {
    try {
      const response = await fetch(`${this._endpoint}/models`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as Qwen3AudioModelResponse;
      this._models = this.normalizeModels(data);
      return this._models;
    } catch (error) {
      this.log.error({ err: error }, `Failed to fetch ${this.config.label} models:`);
      this._models = [this.config.fallbackModel];
      return this._models;
    }
  }

  async loadModel(modelId: string): Promise<boolean> {
    const model = this._models.find((entry) => entry.id === modelId);
    if (model) {
      model.status = 'loaded';
      return true;
    }

    return false;
  }

  async unloadModel(modelId: string): Promise<boolean> {
    const model = this._models.find((entry) => entry.id === modelId);
    if (model) {
      model.status = 'unloaded';
      return true;
    }

    return false;
  }

  /** Normalize the service's catalog, newest shape first. */
  protected normalizeModels(data: Qwen3AudioModelResponse): AudioModel[] {
    const typed = (data.models ?? [])
      .filter((model) => model.type === this.config.kind)
      .map((model) => this.toAudioModel(model));
    if (typed.length > 0) return typed;

    const legacy = data[this.config.legacyListKey];
    if (legacy && legacy.length > 0) return legacy.map((model) => this.toAudioModel(model));

    const voices = this.voicesToModels(data);
    if (voices.length > 0) return voices;

    return [this.config.fallbackModel];
  }

  /** TTS builds may advertise voices instead of models; STT has no equivalent. */
  protected voicesToModels(_data: Qwen3AudioModelResponse): AudioModel[] {
    return [];
  }

  protected toAudioModel(model: Qwen3ModelEntry): AudioModel {
    return {
      id: model.id,
      name: model.name || model.id,
      modality: 'audio',
      type: this.config.kind,
      status: 'loaded',
      runtime: this.type,
      languages: model.languages ?? this.config.defaultLanguages,
      ...defined('sampleRate', model.sampleRate),
      ...defined('metadata', model.metadata),
    };
  }
}
