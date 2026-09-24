import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'fs';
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

// ─── GGUF header inspection ─────────────────────────────────────────────────
// The models directory may contain GGUF files that are not standalone chat
// models: `mmproj` projector files (vision encoders for multimodal models) and
// `*_assistant` draft heads (e.g. Gemma 4 MTP). Loading either as a main model
// fails ("Failed to load model" / "Failed to create context"), and before this
// check the chat panel happily default-selected such a file and silently
// produced no tokens. Reading `general.architecture` from the GGUF header
// lets us exclude them at discovery time.

/** Byte sizes of fixed-size GGUF value types (see gguf-py / GGUF spec). */
const GGUF_FIXED_SIZE: Record<number, number> = {
  0: 1, // UINT8
  1: 1, // INT8
  2: 2, // UINT16
  3: 2, // INT16
  4: 4, // UINT32
  5: 4, // INT32
  6: 4, // FLOAT32
  7: 1, // BOOL
  10: 8, // UINT64
  11: 8, // INT64
  12: 8, // FLOAT64
};

const GGUF_TYPE_STRING = 8;
const GGUF_TYPE_ARRAY = 9;

/** Upper bound on how many header bytes we scan for `general.architecture`. */
const GGUF_HEADER_SCAN_LIMIT = 1 << 20; // 1 MiB

/** Minimal cursor over a GGUF header buffer. Throws past the end. */
class GgufCursor {
  constructor(private readonly buf: Buffer, public pos = 0) {}

  private get remaining(): number {
    return this.buf.length - this.pos;
  }

  u32(): number {
    const v = this.buf.readUInt32LE(this.pos);
    this.pos += 4;
    return v;
  }

  /** Lengths are u64; values beyond Number.MAX_SAFE_INTEGER are impossible here. */
  u64(): number {
    const big = this.buf.readBigUInt64LE(this.pos);
    this.pos += 8;
    return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : Number.MAX_SAFE_INTEGER;
  }

  string(): string {
    const len = this.u64();
    if (len > this.remaining) throw new RangeError('GGUF string overruns buffer');
    const v = this.buf.toString('utf8', this.pos, this.pos + len);
    this.pos += len;
    return v;
  }

  /** Skips one metadata value of the given type (walks string/array elements). */
  skipValue(type: number): void {
    if (type === GGUF_TYPE_STRING) {
      this.string();
      return;
    }
    if (type === GGUF_TYPE_ARRAY) {
      const elemType = this.u32();
      const count = this.u64();
      const fixedSize = GGUF_FIXED_SIZE[elemType];
      if (fixedSize !== undefined) {
        if (fixedSize * count > this.remaining) throw new RangeError('GGUF array overruns buffer');
        this.pos += fixedSize * count;
        return;
      }
      for (let i = 0; i < count; i++) this.skipValue(elemType);
      return;
    }
    const size = GGUF_FIXED_SIZE[type];
    if (size === undefined || size > this.remaining) throw new RangeError('bad GGUF value type');
    this.pos += size;
  }
}

/**
 * Extracts `general.architecture` from a GGUF file without loading the model.
 * Returns `undefined` when the file is not a parseable GGUF (or the key is
 * absent) — callers must then fall back to file-name heuristics.
 */
export function parseGgufArchitecture(buf: Buffer): string | undefined {
  try {
    if (buf.length < 24 || !buf.subarray(0, 4).equals(Buffer.from('GGUF', 'ascii'))) {
      return undefined;
    }
    const cursor = new GgufCursor(buf, 4);
    cursor.u32(); // version
    cursor.u64(); // tensor count
    const kvCount = cursor.u64();
    for (let i = 0; i < kvCount; i++) {
      const key = cursor.string();
      const type = cursor.u32();
      if (key === 'general.architecture') {
        return type === GGUF_TYPE_STRING ? cursor.string() : undefined;
      }
      cursor.skipValue(type);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function ggufArchitecture(filePath: string): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(GGUF_HEADER_SCAN_LIMIT);
    const read = readSync(fd, buf, 0, buf.length, 0);
    return parseGgufArchitecture(buf.subarray(0, read));
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * True when the GGUF *can* be served as a standalone chat model.
 *
 * Excluded (with evidence-based reasons):
 *  - arch `clip` / `mmproj` files: multimodal projector attachments, not
 *    language models — they fail to load immediately.
 *  - arch `*_assistant` (e.g. `gemma4_assistant`, `gemma4-assistant`): MTP
 *    draft heads. llama.cpp requires a main-model context (`ctx_other`) for
 *    them, which node-llama-cpp v3 does not expose, so they can never load.
 * When the header cannot be parsed, fall back to file-name conventions.
 */
function isStandaloneTextModel(fileName: string, architecture: string | undefined): boolean {
  if (architecture) {
    return architecture !== 'clip' && !/assistant$/i.test(architecture);
  }
  const name = fileName.toLowerCase();
  return !/mmproj|(^|[-_.])(mtp|assistant)([-_.]|$)/.test(name);
}

/** Human-readable message for an unknown error value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Matches accelerator/allocator memory failures from llama.cpp (Vulkan, CUDA,
 * Metal, …), e.g. "unable to allocate Vulkan0 buffer", so loads can fall back
 * to CPU-only inference instead of dying.
 */
function isMemoryError(error: unknown): boolean {
  return /unable to allocate|out of (vram|memory)|not enough memory|failed to allocate|insufficient .*memory/i.test(
    errorMessage(error)
  );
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
  /**
   * Current GPU selection for `getLlama()`. Stays `'auto'` unless a load ran
   * out of accelerator memory, in which case the runtime falls back to
   * CPU-only inference for the rest of the process lifetime.
   */
  private _gpuMode: 'auto' | 'cpu' = 'auto';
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
    // Only standalone chat models are listed. Projector files (`mmproj`) and
    // `*_assistant` MTP draft heads are attachments that cannot run on their
    // own — loading them always fails, so they must not appear in the model
    // selectors (where the panel would otherwise auto-select the first entry).
    this._models = files.flatMap((file): TextModel[] => {
      const localPath = join(this.modelsDir, file);
      if (!isStandaloneTextModel(file, ggufArchitecture(localPath))) {
        return [];
      }
      let size = 0;
      try {
        size = statSync(localPath).size;
      } catch {
        // File vanished mid-scan.
      }
      const status =
        this._activeModelId === file ? 'loaded' : this._loadingModelId === file ? 'loading' : 'unloaded';
      return [
        {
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
        },
      ];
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
      const { model, context } = await this.loadRuntime(llamaCpp, modelId, target);
      const session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() });

      this._session = session;
      this._model = model;
      this._context = context;
      this._activeModelId = modelId;
      this._connected = true;
      this.emitModelStatus({ runtime: this.type, modelId, state: 'loaded' });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.emitModelStatus({
        runtime: this.type,
        modelId,
        state: 'error',
        message,
      });
      // Give the propagated error model context: raw native messages like
      // "Failed to create context" are meaningless to the client otherwise.
      throw error instanceof Error
        ? new Error(`Failed to load '${modelId}' on llama.cpp: ${message}`)
        : error;
    } finally {
      this._loadingModelId = null;
    }
  }

  /**
   * Loads the model and creates its context, retrying once on CPU when the
   * accelerator runs out of memory (e.g. Vulkan "unable to allocate buffer").
   * The CPU fallback is sticky: the next load reuses the CPU-only instance
   * instead of failing the same way again.
   */
  private async loadRuntime(
    llamaCpp: LlamaCppModule,
    modelId: string,
    modelPath: string
  ): Promise<{ model: LlamaModelInstance; context: LlamaContextInstance }> {
    try {
      return await this.initContext(llamaCpp, modelPath);
    } catch (error) {
      if (this._gpuMode === 'auto' && isMemoryError(error)) {
        console.warn(
          `[llama.cpp] '${modelId}' could not be loaded on the GPU (${errorMessage(error)}) — retrying with CPU-only inference`
        );
        this._gpuMode = 'cpu';
        this._llama = null;
        return this.initContext(llamaCpp, modelPath);
      }
      throw error;
    }
  }

  /** Single attempt: resolve/initialize the runtime, load model, create context. */
  private async initContext(
    llamaCpp: LlamaCppModule,
    modelPath: string
  ): Promise<{ model: LlamaModelInstance; context: LlamaContextInstance }> {
    if (!this._llama) {
      // First call resolves/validates (and may download) the native binary —
      // this is the slow step that used to look like a silent hang.
      this._llama = await llamaCpp.getLlama({ gpu: this._gpuMode === 'cpu' ? false : 'auto', progressLogs: true });
    }
    const model = await this._llama.loadModel({ modelPath });
    try {
      const context = await model.createContext({ contextSize: 4096 });
      return { model, context };
    } catch (error) {
      // Context creation can fail after the weights are resident; dispose the
      // model so a CPU retry (or the next load) starts from a clean slate.
      try {
        await model.dispose();
      } catch {
        // Model may already be disposed.
      }
      throw error;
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
    // NEVER pass an empty array to setChatHistory: verified against
    // node-llama-cpp 3.20, `setChatHistory([])` poisons some chat wrappers —
    // every subsequent prompt() then resolves to "" with no tokens (seen with
    // Qwen3.8-style models; Qwen2.5 tolerates it). `resetChatHistory()`
    // restores a valid state, and a fresh session has nothing to reset.
    if (history.length > 0) {
      session.setChatHistory(history);
    } else {
      session.resetChatHistory();
    }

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
      // A healthy generation streams tokens; an empty result with no tokens
      // usually means the context came up broken (e.g. llama.cpp "recovered"
      // from a VRAM allocation failure into a non-functional context) or the
      // GGUF itself is defective. Log loudly — this previously looked like a
      // silent chat hang on the client.
      if (!result && !onToken) {
        console.warn(
          `[llama.cpp] generation on '${modelId}' produced no output — ` +
            'the model file may be defective or the runtime context is degraded; try unloading/reloading or another model'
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