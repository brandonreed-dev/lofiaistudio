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
 *
 * Implementation notes (node-llama-cpp v3 API):
 *  - `LlamaChatSession.prompt()` takes a single prompt *string*; conversation
 *    context is set explicitly with `setChatHistory()` before each request, so
 *    the adapter is stateless and chat sessions cannot contaminate each other.
 *  - `getLlama()` resolves/validates (and on first run downloads) the native
 *    binary, so the `Llama` instance is cached for the process lifetime.
 *  - All lifecycle operations are serialized: node-llama-cpp evaluates one
 *    prompt per context sequence, and unloading mid-generation would dispose
 *    the sequence out from under a running prompt.
 */

/** Abort a generation that has produced nothing for this long (ms). */
const GENERATION_TIMEOUT_MS = Number(process.env.TEXT_GEN_TIMEOUT_MS ?? 5 * 60 * 1000);

function defaultModelsDir(): string {
  const configDir = process.env.LOFIAISTUDIO_CONFIG_DIR ?? join(homedir(), '.lofiaistudio');
  return join(configDir, 'models', 'text');
}

/** Best-effort quantization label from a GGUF file name (e.g. 'Q4_K_M'). */
function quantizationForFileName(fileName: string): string | undefined {
  const match = fileName.match(/(IQ[1-4]\w*|Q[2-8][\w_]*|F16|BF16|FP16|F32)/i);
  return match ? match[1].toUpperCase() : undefined;
}

/** Minimum v3 runtime surface the adapter needs (kept narrow for test doubles). */
type LlamaCppModule = {
  getLlama(options?: Record<string, unknown>): Promise<LlamaInstance>;
  LlamaChatSession: new (options: Record<string, unknown>) => LlamaSession;
};

type LlamaInstance = {
  loadModel(options: { modelPath: string }): Promise<LlamaModelInstance>;
};

type LlamaModelInstance = {
  createContext(options?: Record<string, unknown>): Promise<LlamaContextInstance>;
  dispose(): Promise<void>;
};

type LlamaContextInstance = {
  getSequence(): unknown;
  dispose(): Promise<void>;
};

type LlamaSession = {
  prompt(prompt: string, options?: Record<string, unknown>): Promise<string>;
  setChatHistory(history: Array<Record<string, unknown>>): void;
  resetChatHistory(): void;
  dispose(options?: { disposeSequence?: boolean }): void;
};
export class LlamaCppAdapter extends BaseRuntimeAdapter implements TextAdapter {
  readonly type = 'llama-cpp' as const;
  private readonly modelsDir: string;
  /** Cached node-llama-cpp module (native import is expensive). */
  private _module: LlamaCppModule | null = null;
  /** Cached `Llama` instance — binary resolution is expensive and repeatable. */
  private _llama: LlamaInstance | null = null;
  private _activeModelId: string | null = null;
  /** Model currently being loaded (drives `status: 'loading'` in listings). */
  private _loadingModelId: string | null = null;
  private _session: LlamaSession | null = null;
  private _model: LlamaModelInstance | null = null;
  private _context: LlamaContextInstance | null = null;
  /**
   * Serialization queue: node-llama-cpp evaluates one prompt per sequence, and
   * load/unload must never interleave with a running generation.
   */
  private _queue: Promise<unknown> = Promise.resolve();

  constructor(modelsDir?: string) {
    // No external endpoint; the model files live on this machine.
    super('built-in: node-llama-cpp');
    this.modelsDir = modelsDir ?? defaultModelsDir();
  }

  /** Runs `fn` after every previously queued lifecycle/generation step. */
  private runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this._queue.then(fn, fn);
    // Keep the chain alive even when a step fails.
    this._queue = run.catch(() => undefined);
    return run;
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
    // Drop the native instance too; the next load re-initializes it.
    this._llama = null;
    this._module = null;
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
      const status =
        this._activeModelId === file ? 'loaded' : this._loadingModelId === file ? 'loading' : 'unloaded';
      return {
        id: file,
        name: file.replace(/\.gguf$/i, ''),
        modality: 'text',
        status,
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
    return this.runExclusive(() => this.loadModelLocked(modelId));
  }

  /** Load implementation that must run inside the queue (see `runExclusive`). */
  private async loadModelLocked(modelId: string): Promise<boolean> {
    await this.unloadModelLocked();

    const target = join(this.modelsDir, modelId);
    if (!existsSync(target) || !modelId.toLowerCase().endsWith('.gguf')) {
      throw new Error(`Model file not found: ${modelId} (expected a .gguf in ${this.modelsDir})`);
    }

    this._loadingModelId = modelId;
    this.emitModelStatus({ runtime: this.type, modelId, state: 'loading' });
    try {
      const llamaCpp = await this.module();
      if (!this._llama) {
        // First call resolves/validates (and may download) the native binary —
        // this is the slow step that used to look like a silent hang.
                this._llama = await llamaCpp.getLlama({ gpu: 'auto', progressLogs: true });
      }
      const model = await this._llama.loadModel({ modelPath: target });
      const context = await model.createContext({ contextSize: 4096 });
      const session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() });

      this._session = session;
      this._model = model;
      this._context = context;
      this._activeModelId = modelId;
      this._connected = true;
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

  async unloadModel(_modelId?: string): Promise<boolean> {
    return this.runExclusive(() => this.unloadModelLocked());
  }

  /** Unload implementation that must run inside the queue (see `runExclusive`). */
  private async unloadModelLocked(): Promise<boolean> {
    const modelId = this._activeModelId;
    // Dispose the session first: it owns the context sequence.
    try {
      this._session?.dispose({ disposeSequence: true });
    } catch {
      // Session may already be disposed.
    }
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
    if (modelId) {
      this.emitModelStatus({ runtime: this.type, modelId, state: 'unloaded' });
    }
    return true;
  }

  private async module(): Promise<LlamaCppModule> {
    if (!this._module) {
      this._module = (await import('node-llama-cpp')) as unknown as LlamaCppModule;
    }
    return this._module;
  }

  private async ensureLoaded(modelId: string): Promise<void> {
    if (this._activeModelId === modelId && this._session) return;
    await this.loadModelLocked(modelId);
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    signal?: AbortSignal
  ): Promise<string> {
    return this.runExclusive(async () => {
      await this.ensureLoaded(modelId);
      if (!this._session) {
        throw new Error('llama.cpp session not available — the model may have failed to load');
      }
      return this.generate(modelId, messages, params, onToken, signal);
    });
  }

  /** Prompt execution (must run inside the queue). */
  private async generate(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    signal?: AbortSignal
  ): Promise<string> {
    const session = this._session;
    if (!session) {
      throw new Error('llama.cpp session not available — the model may have failed to load');
    }

    const mapped = messages
      .filter((message) => ['system', 'user', 'assistant'].includes(message.role))
      .map((message) => ({ role: message.role, content: String(message.content ?? '') }));

    // ES2022 has no `findLastIndex`; scan backwards manually.
    let lastUserIndex = -1;
    for (let i = mapped.length - 1; i >= 0; i--) {
      if (mapped[i].role === 'user') {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex === -1) {
      throw new Error('No user message in the request — nothing to generate a reply to');
    }

    // node-llama-cpp v3 is chat-template aware: install the *context* (every
    // turn before the final user message) as history, then prompt with the
    // final user text. `prompt()` appends the user turn itself, so it must be
    // excluded from the history — otherwise it would be duplicated (or, worse,
    // a non-string would end up inside the history and poison the template).
    const history: Array<Record<string, unknown>> = [];
    for (let i = 0; i < lastUserIndex; i++) {
      const message = mapped[i];
      if (message.role === 'system') {
        history.push({ type: 'system', text: message.content });
      } else if (message.role === 'assistant') {
        history.push({ type: 'model', response: [message.content] });
      } else {
        history.push({ type: 'user', text: message.content });
      }
    }
    session.setChatHistory(history);

    const generationOptions: Record<string, unknown> = {};
    if (params.temperature !== undefined) generationOptions.temperature = params.temperature;
    if (params.topK !== undefined) generationOptions.topK = params.topK;
    if (params.topP !== undefined) generationOptions.topP = params.topP;
    if (params.repeatPenalty !== undefined) generationOptions.repeatPenalty = params.repeatPenalty;
    if (params.maxTokens !== undefined) generationOptions.maxTokens = params.maxTokens;
    if (params.seed !== undefined) generationOptions.seed = params.seed;
    // node-llama-cpp v3 spells stop strings `customStopTriggers`
    // (`stopSequences` does not exist and was silently ignored).
    if (params.stop && params.stop.length > 0) generationOptions.customStopTriggers = params.stop;
    if (onToken) generationOptions.onTextChunk = onToken;

    // Combine the caller's signal (client disconnect / stop) with a timeout so
    // a wedged generation surfaces as an error instead of holding the session
    // (and its internal evaluation lock) forever.
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, GENERATION_TIMEOUT_MS);

    try {
      const result = await session.prompt(mapped[lastUserIndex].content, {
        ...generationOptions,
        signal: controller.signal,
        stopOnAbortSignal: true,
      });
      if (timedOut) {
        throw new Error(
          `llama.cpp generation timed out after ${Math.round(GENERATION_TIMEOUT_MS / 1000)}s on '${modelId}'`
        );
      }
      return result;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    signal?: AbortSignal
  ): Promise<string> {
    return this.chat(
      modelId,
      [{ id: 'user', role: 'user', content: prompt, timestamp: new Date() }],
      params,
      onToken,
      signal
    );
  }
}