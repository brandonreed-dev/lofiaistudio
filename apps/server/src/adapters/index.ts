export { BaseRuntimeAdapter } from './base.js';
export type {
  RuntimeAdapter,
  TextAdapter,
  ImageAdapter,
  SttAdapter,
  TtsAdapter,
  VideoAdapter,
  Model3DAdapter,
} from './base.js';
export { OllamaAdapter } from './ollama.js';
export { ComfyUIAdapter } from './comfyui.js';
export { UnslothAdapter } from './unsloth.js';
export { Qwen3ASRAdapter } from './qwen3-asr.js';
export { Qwen3TTSAdapter } from './qwen3-tts.js';
export { LlamaCppAdapter } from './llamaCpp.js';
export { TransformersAudioAdapter } from './transformers.js';
export { OpenAICompatibleAdapter } from './openaiCompatible.js';

import type { Model, RuntimeType, RuntimeStatus } from '@lofiaistudio/shared';
import { OllamaAdapter } from './ollama.js';
import { ComfyUIAdapter } from './comfyui.js';
import { UnslothAdapter } from './unsloth.js';
import { Qwen3ASRAdapter } from './qwen3-asr.js';
import { Qwen3TTSAdapter } from './qwen3-tts.js';
import { LlamaCppAdapter } from './llamaCpp.js';
import { TransformersAudioAdapter } from './transformers.js';
import { OpenAICompatibleAdapter } from './openaiCompatible.js';
import type { RuntimeAdapter } from './base.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('adapters');

// Adapter registry - manages all runtime adapters
export class AdapterRegistry {
  private adapters: Map<RuntimeType, RuntimeAdapter> = new Map();

  // Register an adapter
  register(adapter: RuntimeAdapter): void {
    this.adapters.set(adapter.type, adapter);
  }

  // Get an adapter by type
  get<T extends RuntimeAdapter>(type: RuntimeType): T | undefined {
    return this.adapters.get(type) as T | undefined;
  }

  // Get all registered adapters
  getAll(): RuntimeAdapter[] {
    return Array.from(this.adapters.values());
  }

  /**
   * Find a model by id, optionally constrained to a runtime and/or modality.
   *
   * A ComfyUI install can expose the same checkpoint as both an image and a 3D
   * model: `CheckpointLoaderSimple` and `ImageOnlyCheckpointLoader` read the same
   * checkpoints folder, so `hunyuan_3d_v2.1.safetensors` appears in both lists.
   * Callers that know what they are asking for must pass `modality`, or the first
   * entry wins and a 3D request resolves the image row.
   */
  async findModel(
    modelId: string,
    runtime?: RuntimeType,
    modality?: Model['modality'],
  ): Promise<{ adapter: RuntimeAdapter; model: Model } | undefined> {
    const matches = (entry: Model) => entry.id === modelId && (!modality || entry.modality === modality);

    if (runtime) {
      const adapter = this.get(runtime);
      if (!adapter) {
        return undefined;
      }

      const model = (await adapter.getModels()).find(matches);
      return model ? { adapter, model } : undefined;
    }

    for (const adapter of this.adapters.values()) {
      try {
        const model = (await adapter.getModels()).find(matches);
        if (model) {
          return { adapter, model };
        }
      } catch {
        // A single adapter failing to list models shouldn't break resolution
        // for models owned by other adapters. Skip and continue.
      }
    }

    return undefined;
  }

  /**
   * Ensure the given adapter is connected, attempting a connection if it isn't.
   * Returns true if the adapter is connected (or was successfully connected),
   * false otherwise. Never throws.
   */
  async ensureConnected(adapter: RuntimeAdapter): Promise<boolean> {
    if (adapter.isConnected()) return true;
    try {
      return await adapter.connect();
    } catch {
      return false;
    }
  }

  // Connect to all adapters and return their statuses
  async connectAll(): Promise<RuntimeStatus[]> {
    const statuses: RuntimeStatus[] = [];

    for (const adapter of this.adapters.values()) {
      try {
        await adapter.connect();
        const status = await adapter.getStatus();
        statuses.push(status);
      } catch (error) {
        log.error({ err: error }, `Failed to connect to ${adapter.type}:`);
        statuses.push({
          type: adapter.type,
          connected: false,
          endpoint: adapter.endpoint,
          models: [],
        });
      }
    }

    return statuses;
  }

  // Get status of all adapters
  async getStatuses(): Promise<RuntimeStatus[]> {
    const statuses: RuntimeStatus[] = [];

    for (const adapter of this.adapters.values()) {
      try {
        const status = await adapter.getStatus();
        statuses.push(status);
      } catch (error) {
        log.error({ err: error }, `Failed to get status for ${adapter.type}:`);
        statuses.push({
          type: adapter.type,
          connected: false,
          endpoint: adapter.endpoint,
          models: [],
        });
      }
    }

    return statuses;
  }
}

// Create and configure the default adapter registry
export function createAdapterRegistry(config: {
  ollamaEndpoint?: string;
  comfyuiEndpoint?: string;
  unslothEndpoint?: string;
  /** `sk-unsloth-…` key from the Unsloth app (optional on keyless installs). */
  unslothApiKey?: string;
  qwen3AudioEndpoint?: string;
  /**
   * A generic OpenAI-compatible server (LM Studio, `llama.cpp --server`, vLLM). Absent
   * means "not configured", which is why the adapter refuses to connect rather than
   * probing a guessed address.
   */
  openaiCompatibleEndpoint?: string;
  /** Directory containing LoFi-managed GGUF models for the built-in engine. */
  llamaCppModelsDir?: string;
  /** Extra read-only roots for the same engine — the shipped `defaults/models/text`. */
  llamaCppExtraModelsDirs?: readonly string[];
  /** Directory containing LoFi-managed ONNX audio repos for the built-in engine. */
  transformersModelsDir?: string;
  /** Extra read-only roots for the same engine — the shipped `defaults/models/audio`. */
  transformersExtraModelsDirs?: readonly string[];
}): AdapterRegistry {
  const registry = new AdapterRegistry();

  // Register the built-in llama.cpp engine FIRST so it is preferred for text
  // (models downloaded through the Models panel resolve before Ollama).
  registry.register(new LlamaCppAdapter(config.llamaCppModelsDir, config.llamaCppExtraModelsDirs));

  // Register the built-in transformers.js audio engine BEFORE the external
  // Qwen3 wrappers so models downloaded through the Models panel (ONNX repos
  // under `models/audio/`) resolve locally-first; the external Qwen3 service
  // only serves models it hosts itself.
  registry.register(
    new TransformersAudioAdapter(config.transformersModelsDir, undefined, config.transformersExtraModelsDirs),
  );

  // Register Ollama adapter (Text)
  registry.register(new OllamaAdapter(config.ollamaEndpoint));

  // Register ComfyUI adapter (Image)
  registry.register(new ComfyUIAdapter(config.comfyuiEndpoint));

  // Register Qwen3 adapters (Audio)
  registry.register(new Qwen3ASRAdapter(config.qwen3AudioEndpoint));

  registry.register(new Qwen3TTSAdapter(config.qwen3AudioEndpoint));

  // Register Unsloth Desktop LAST: it is a general-purpose local server
  // (text/image/video/audio), so it should only win when explicitly selected
  // as the provider — existing local-first ordering stays untouched.
  registry.register(new UnslothAdapter(config.unslothEndpoint, config.unslothApiKey));

  // The generic OpenAI-compatible server, registered last for the same reason as Unsloth:
  // it only ever wins when explicitly selected as the provider, because its endpoint is
  // whatever the user pointed it at.
  registry.register(new OpenAICompatibleAdapter(config.openaiCompatibleEndpoint));

  return registry;
}
