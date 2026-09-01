import { existsSync, readdirSync, statSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type {
  ChatMessage,
  Model,
  Modality,
  RuntimeStatus,
  TextGenerationParams,
  TextModel,
} from '@lofiaistudio/shared';
import { BaseRuntimeAdapter, TextAdapter } from './base.js';

/**
 * The built-in, LoFi-managed local text engine.
 *
 * Runs GGUF models downloaded through the Models panel (stored under
 * `<configDir>/models/text/`) using node-llama-cpp, so no external app
 * (Ollama etc.) is required for text inference.
 *
 * node-llama-cpp is imported lazily — it ships native addons and can be
 * slow/heavy to load, and tests shouldn't have to touch it.
 */

function defaultModelsDir(): string {
  const configDir = process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(homedir(), '.lofiaistudio');
  return join(configDir, 'models', 'text');
}

/** Best-effort quantization label from a GGUF file name (e.g. "Q4_K_M"). */
function quantizationForFileName(fileName: string): string | undefined {
  const match = fileName.match(/(IQ[1-4]\w*|Q[2-8][\w_]*|F16|BF16|FP16|F32)/i);
  return match ? match[1].toUpperCase() : undefined;
}

type LlamaSession = {
  prompt(messages: Array<{ role: string; content: string }>, options?: Record<string, unknown>): Promise<string>;
};
export class LlamaCppAdapter extends BaseRuntimeAdapter implements TextAdapter {
  readonly type = 'llama-cpp' as const;
  private readonly modelsDir: string;
  private _activeModelId: string | null = null;
  private _session: LlamaSession | null = null;
  private _model: { dispose(): Promise<void> } | null = null;
  private _context: { dispose(): Promise<void> } | null = null;

  constructor(modelsDir?: string) {
    // No external endpoint; the model files live on this machine.
    super('built-in: node-llama-cpp');
    this.modelsDir = modelsDir ?? defaultModelsDir();
  }

  getSupportedModalities(): Modality[] {
    return ['text'];
  }

  async connect(): Promise<boolean> {
    try {
      await this.getModels();
      this._connected = true;
      return true;
    } catch (error) {
      console.error('LlamaCppAdapter connect failed:', error);
      this._connected = false;
      return false;
    }
  }

  async disconnect(): Promise<void> {
    await this.unloadModel();
    this._connected = false;
  }

  async getStatus(): Promise<RuntimeStatus> {
    const models = await this.getModels();
    return {
      type: this.type,
      connected: this._connected,
      endpoint: 'Built-in (node-llama-cpp)',
      models,
    };
  }

  async getModels(): Promise<Model[]> {
    if (!existsSync(this.modelsDir)) {
      this._models = [];
      return this._models;
    }
    const files = readdirSync(this.modelsDir).filter((entry) => entry.toLowerCase().endsWith('.gguf'));
    this._models = files.map((file): TextModel => {
      const localPath = join(this.modelsDir, file);
      let size = 0;
      try {
        size = statSync(localPath).size;
      } catch {
        // File vanished mid-scan.
      }
      return {
        id: file,
        name: file.replace(/\.gguf$/i, ''),
        modality: 'text',
        status: this._activeModelId === file ? 'loaded' : 'unloaded',
        runtime: this.type,
        supportsStreaming: true,
        source: 'huggingface',
        localPath,
        metadata: {
          fileSize: size,
          quantization: quantizationForFileName(file),
          engine: 'node-llama-cpp',
        },
      };
    });
    return this._models;
  }
  async loadModel(modelId: string): Promise<boolean> {
    await this.unloadModel();

    const target = join(this.modelsDir, modelId);
    if (!existsSync(target) || !modelId.toLowerCase().endsWith('.gguf')) {
      throw new Error(`Model file not found: ${modelId} (expected a .gguf in ${this.modelsDir})`);
    }

    const llamaCpp = await import('node-llama-cpp');
    const llama = await llamaCpp.getLlama({ gpu: 'auto' });
    const model = await llama.loadModel({ modelPath: target });
    const context = await model.createContext({ contextSize: 4096 });
    const session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() }) as unknown as LlamaSession;

    this._session = session;
    this._model = model;
    this._context = context;
    this._activeModelId = modelId;
    this._connected = true;
    return true;
  }

  async unloadModel(_modelId?: string): Promise<boolean> {
    // Dispose the context first, then the model (model disposal tears down
    // any remaining sequences, but an explicit context dispose is cleaner).
    try {
      await this._context?.dispose();
    } catch {
      // Context may already be disposed.
    }
    try {
      await this._model?.dispose();
    } catch {
      // Model may already be disposed.
    }
    this._session = null;
    this._model = null;
    this._context = null;
    this._activeModelId = null;
    return true;
  }

  private async ensureLoaded(modelId: string): Promise<void> {
    if (this._activeModelId === modelId && this._session) return;
    await this.loadModel(modelId);
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void
  ): Promise<string> {
    await this.ensureLoaded(modelId);
    if (!this._session) {
      throw new Error('llama.cpp session not available — the model may have failed to load');
    }

    const generationOptions: Record<string, unknown> = {};
    if (params.temperature !== undefined) generationOptions.temperature = params.temperature;
    if (params.topK !== undefined) generationOptions.topK = params.topK;
    if (params.topP !== undefined) generationOptions.topP = params.topP;
    if (params.repeatPenalty !== undefined) generationOptions.repeatPenalty = params.repeatPenalty;
    if (params.maxTokens !== undefined) generationOptions.maxTokens = params.maxTokens;
    if (params.seed !== undefined) generationOptions.seed = params.seed;
    if (params.stop && params.stop.length > 0) generationOptions.stopSequences = params.stop;
    if (onToken) generationOptions.onTextChunk = onToken;

    const mapped = messages
      .filter((message) => ['system', 'user', 'assistant'].includes(message.role))
      .map((message) => ({ role: message.role, content: String(message.content ?? '') }));

    return this._session.prompt(mapped, generationOptions);
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void
  ): Promise<string> {
    return this.chat(
      modelId,
      [{ id: 'user', role: 'user', content: prompt, timestamp: new Date() }],
      params,
      onToken
    );
  }
}