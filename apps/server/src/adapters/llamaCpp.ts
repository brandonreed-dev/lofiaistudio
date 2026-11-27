import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import type {
  ChatMessage,
  ExcludedModelFile,
  Model,
  Modality,
  RuntimeStatus,
  TextGenerationParams,
  TextModel,
} from '@lofiaistudio/shared';
import { classifyGguf, matchesParent } from './ggufRoles.js';
import {
  BaseRuntimeAdapter,
  TextAdapter,
  type EmbedCapableAdapter,
  type ToolRoundMessage,
  type ToolRoundResult,
  type UsageListener,
} from './base.js';
import { defaultModelsDir } from '../services/paths.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('llama-cpp');

/**
 * The bundled engine's version, read from its own manifest the first time it is needed.
 *
 * Not imported eagerly: `node-llama-cpp` ships native addons and is loaded lazily, and a version string is
 * not worth pulling that in at boot. `import.meta.resolve` + the package manifest is the published path —
 * `require('node-llama-cpp/package.json')` is refused by its `exports` map, which is why this does not
 * simply require it. Falls back to the word "bundled" when the manifest cannot be found, because a wrong
 * version is worse than none.
 */
let engineVersionCache: string | undefined;
function engineVersion(): string {
  if (engineVersionCache !== undefined) return engineVersionCache;
  try {
    const resolve = (import.meta as { resolve?: (id: string) => string }).resolve;
    const resolved = resolve?.('node-llama-cpp');
    if (resolved) {
      const manifest = fileURLToPath(new URL('../package.json', resolved));
      const version = (JSON.parse(readFileSync(manifest, 'utf8')) as { version?: string }).version;
      engineVersionCache = version ?? 'bundled';
      return engineVersionCache;
    }
  } catch {
    // Manifest not on disk (a packaged build); the message says "this build" instead.
  }
  engineVersionCache = 'bundled';
  return engineVersionCache;
}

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
 *  - Streaming goes through `onResponseChunk`, not `onTextChunk`: v3's
 *    `onTextChunk` (like `prompt()`'s return value) carries only the *main*
 *    response, while reasoning models (Qwen3.5/3.8, DeepSeek-R1, …) emit their
 *    chain of thought as `thought` segments. Those were invisible to clients —
 *    the chat panel stayed silent for the whole reasoning phase and a token
 *    budget spent entirely on thinking produced an empty reply. See
 *    `generate()`.
 *  - Both a load and a generation run under watchdogs (`TEXT_LOAD_TIMEOUT_MS`,
 *    `TEXT_GEN_TIMEOUT_MS`) so a wedged native call reports an error instead of
 *    blocking the serialization queue — and with it every later chat — forever.
 *    The generation watchdog measures *idle* time, so a model that keeps
 *    producing tokens is never cut off mid-answer.
 */

/**
 * Abort a generation that has produced no output for this long (ms).
 *
 * This is an *idle* deadline, not a total one: the watchdog is reset by every
 * generated chunk, so a model that keeps streaming is never cut off mid-answer
 * (a large model can legitimately generate for many minutes), while a wedged
 * evaluation still surfaces as an error instead of holding the session — and
 * its internal evaluation lock — forever.
 */
function generationTimeoutMs(): number {
  const configured = Number(process.env.TEXT_GEN_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 5 * 60 * 1000;
}

/** Message for a watchdog trip on either abort path (thrown or returned). */
function generationTimeoutMessage(modelId: string): string {
  return (
    `llama.cpp generation on '${modelId}' timed out after ` +
    `${Math.round(generationTimeoutMs() / 1000)}s without producing any output`
  );
}

/**
 * Give up on a model load that has not finished for this long (ms).
 *
 * A native load cannot be cancelled, but letting a stalled one run forever is
 * worse: every operation is serialized, so a load that never returns keeps the
 * queue busy and *every* later chat hangs with no tokens and no error — the
 * "built-in models never stream, it looks like the model never loads" symptom.
 * The watchdog releases the queue and reports what happened instead.
 */
function loadTimeoutMs(): number {
  const configured = Number(process.env.TEXT_LOAD_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 10 * 60 * 1000;
}

/**
 * Give up on a *frozen* model load after this long without progress (ms).
 *
 * Distinct from `loadTimeoutMs()`: this one measures time since the last
 * `onLoadProgress` tick, so a load that is merely slow (a big model on a slow
 * disk, or CPU inference) is never killed — while a load whose GPU driver has
 * wedged is caught long before the total deadline.
 */
function loadStallMs(): number {
  const configured = Number(process.env.TEXT_LOAD_STALL_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 90_000;
}

/**
 * Give up on resolving the native engine after this long (ms).
 *
 * `getLlama()` validates a prebuilt GPU binary by **forking a helper process**
 * before loading it. That helper's output is suppressed and its internal
 * timeout is a hard-coded five minutes, so on systems where it never reports
 * back the *first chat* sits at "loading…" for minutes and then quietly runs on
 * the CPU — which looks exactly like "the built-in model never loads".
 * Bounding the wait ourselves turns that into a quick, visible CPU fallback.
 */
function engineTimeoutMs(): number {
  const configured = Number(process.env.TEXT_ENGINE_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 90_000;
}

/** How often the "still resolving the engine" notice is logged (ms). */
const ENGINE_NOTICE_MS = 30_000;

/**
 * Backend preference for the built-in engine: `"auto"` (default — GPU when it
 * works) or `"cpu"` to force CPU-only inference (`TEXT_LLAMA_GPU=cpu`).
 *
 * Worth knowing: on Windows, node-llama-cpp validates every **GPU** binary by
 * forking a helper process before loading it (CPU builds skip that step
 * completely), and that helper has a hard-coded five-minute timeout with its
 * output suppressed. When it misbehaves the first chat can sit at "loading…"
 * for minutes or silently drop to the CPU — so `TEXT_LLAMA_GPU=cpu` is the
 * escape hatch: slower generation, but no validation fork at all.
 */
function preferredGpuMode(): 'auto' | 'cpu' {
  const requested = (process.env.TEXT_LLAMA_GPU ?? '').trim().toLowerCase();
  return ['cpu', 'false', 'none', 'off'].includes(requested) ? 'cpu' : 'auto';
}

/**
 * Marker for "the native load stopped making progress".
 *
 * Used as the abort reason of the load attempt so the caller can tell a stall
 * apart from a plain load failure and fall back to CPU-only inference.
 */
class LoadStallError extends Error {}

function isLoadStall(error: unknown): boolean {
  return error instanceof LoadStallError || /stalled|abort/i.test(errorMessage(error));
}

/**
 * Upper bound on the context window the built-in engine opens.
 *
 * Tool rounds document every function the agent may call inside the prompt, and a model with many
 * skills can need well over the old fixed 4096-token window — which failed with "the default
 * context shift strategy did not return a history that fits the context size". The GGUF's declared
 * `<arch>.context_length` is the honest window (Qwen3.5 files declare 262 144), so the context is
 * sized from that, clamped so one model cannot pin an unbounded KV cache.
 */
const MAX_CONTEXT_SIZE = 32_768;

/**
 * The fixed window used before `MAX_CONTEXT_SIZE` existed, kept as the floor: a model that
 * declares a smaller trained context keeps the 4096 tokens every older build gave it.
 */
const DEFAULT_CONTEXT_SIZE = 4096;

/**
 * How long a generation may run without producing its first chunk before the
 * adapter logs a notice (ms).
 *
 * The first chunk is preceded by prompt evaluation plus the engine's warm-up;
 * with a contended GPU (or a model that had to be partially offloaded to the
 * CPU) that can take tens of seconds during which nothing streams at all. A
 * single log line turns that silence into something explainable.
 */
const FIRST_OUTPUT_NOTICE_MS = 15_000;

/** Best-effort quantization label from a GGUF file name (e.g. 'Q4_K_M'). */
function quantizationForFileName(fileName: string): string | undefined {
  const match = fileName.match(/(IQ[1-4]\w*|Q[2-8][\w_]*|F16|BF16|FP16|F32)/i);
  return match?.[1]?.toUpperCase();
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
const GGUF_HEADER_SCAN_LIMIT = 8 << 20; // 8 MiB

/** Minimal cursor over a GGUF header buffer. Throws past the end. */
class GgufCursor {
  constructor(
    private readonly buf: Buffer,
    public pos = 0,
  ) {}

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
  return parseGgufFacts(buf).architecture;
}

/**
 * The two header facts that identify what a GGUF is (`ggufRoles.ts` decides the role).
 *
 * `hasLanguageModelKeys` is the one that separates a language model from a file that only borrowed the
 * GGUF container: a decoder describes `<arch>.context_length` and `<arch>.block_count`, a diffusion model
 * exported by another tool describes neither. Measured on a real folder, a Wan video model carried three
 * metadata keys in total and a Qwen-Image file carried none — both were being listed as chat models.
 */
export function parseGgufFacts(buf: Buffer): {
  architecture?: string;
  hasLanguageModelKeys: boolean;
  parsed: boolean;
  /** The model's declared `<arch>.context_length`, when the header carried one. */
  contextLength?: number;
} {
  try {
    if (buf.length < 24 || !buf.subarray(0, 4).equals(Buffer.from('GGUF', 'ascii'))) {
      return { hasLanguageModelKeys: false, parsed: false };
    }
    const cursor = new GgufCursor(buf, 4);
    cursor.u32(); // version
    cursor.u64(); // tensor count
    const kvCount = cursor.u64();
    let architecture: string | undefined;
    let contextLength: number | undefined;
    let hasLanguageModelKeys = false;
    try {
      for (let i = 0; i < kvCount; i++) {
        const key = cursor.string();
        const type = cursor.u32();
        // The architecture is a *value* we read, so it must not also be skipped — a second read would eat
        // the next key's length prefix and desynchronise the whole header.
        if (key === 'general.architecture' && type === GGUF_TYPE_STRING) {
          architecture = cursor.string();
          continue;
        }
        if (key.endsWith('.context_length') && (type === 4 || type === 10 || type === 11)) {
          hasLanguageModelKeys = true;
          const value = type === 4 ? cursor.u32() : cursor.u64();
          if (value > 0 && Number.isSafeInteger(value)) contextLength = value;
          continue;
        }
        if (key.endsWith('.context_length') || key.endsWith('.block_count')) {
          hasLanguageModelKeys = true;
        }
        cursor.skipValue(type);
      }
    } catch {
      // The key/value block can dwarf the bytes we scanned: `tokenizer.ggml.tokens` and `…merges` are
      // hundreds of thousands of strings, and they come *after* the two keys that identify a model. So a
      // scan that runs out mid-block is a **partial** read, not an unreadable file — keeping what was
      // already read is the difference between a 5 GB GGUF being classified and being reported as broken.
    }
    const parsed = architecture !== undefined || hasLanguageModelKeys;
    return {
      ...(architecture !== undefined ? { architecture } : {}),
      ...(contextLength !== undefined ? { contextLength } : {}),
      hasLanguageModelKeys,
      parsed,
    };
  } catch {
    return { hasLanguageModelKeys: false, parsed: false };
  }
}

function ggufFacts(filePath: string): {
  architecture?: string;
  hasLanguageModelKeys: boolean;
  parsed: boolean;
  contextLength?: number;
} {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(GGUF_HEADER_SCAN_LIMIT);
    const read = readSync(fd, buf, 0, buf.length, 0);
    return parseGgufFacts(buf.subarray(0, read));
  } catch {
    return { hasLanguageModelKeys: false, parsed: false };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * The engine's own rejection of an architecture it was never built with, made legible.
 *
 * `llama.cpp` says `unknown model architecture: 'lfm3'` (or `unsupported model architecture: ...`), and
 * without this the panel showed a raw native string for a file that is perfectly valid — it is simply
 * newer than the bundled engine. The answer is not "unsupported", it is "this engine", so the message
 * names the engine version and the two ways forward.
 */
function unsupportedArchitectureError(
  modelId: string,
  message: string,
  engineVersion: string,
): { architecture: string; error: Error } | undefined {
  const match = /(?:unknown|unsupported) model architecture:\s*'?([a-z0-9_.-]+)'?/i.exec(message);
  if (!match) return undefined;
  const arch = match[1] ?? 'unknown';
  const error = new Error(
    `'${modelId}' is a \`${arch}\` model, which this build of node-llama-cpp (${engineVersion}) cannot load. ` +
      'Run it through a local llama.cpp server instead (Servers → Add server, then point the app at ' +
      'its endpoint), or install an engine that supports the architecture. ' +
      `Underlying error: ${message}`,
  );
  return { architecture: arch, error };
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
    errorMessage(error),
  );
}

/** Minimum v3 runtime surface the adapter needs (kept narrow for test doubles). */
type LlamaCppModule = {
  getLlama(options?: Record<string, unknown>): Promise<LlamaInstance>;
  LlamaChatSession: new (options: Record<string, unknown>) => LlamaSession;
  /**
   * The lower-level chat surface tool rounds use: unlike `LlamaChatSession.prompt`, its
   * `generateResponse` forwards `onResponseChunk` (reasoning segments included) and hands finished
   * function calls back instead of invoking their handlers — which is what lets the Studio's
   * approval gate sit between the call and the tool.
   */
  LlamaChat: new (options: { contextSequence: unknown }) => LlamaToolChat;
};

type LlamaToolChat = {
  generateResponse(
    history: Array<Record<string, unknown>>,
    options?: Record<string, unknown>,
  ): Promise<{
    response: string;
    functionCalls?: Array<{ functionName: string; params?: Record<string, unknown> }>;
  }>;
  dispose(options?: { disposeSequence?: boolean }): void;
};

type LlamaInstance = {
  /** Resolved backend (`'vulkan' | 'cuda' | 'metal' | 'cpu'`, …). */
  gpu?: string;
  loadModel(options: {
    modelPath: string;
    /** 0…1 load progress — used to tell a slow load apart from a frozen one. */
    onLoadProgress?: (progress: number) => void;
    /** Aborts the load (checked as the weights are read). */
    loadSignal?: AbortSignal;
  }): Promise<LlamaModelInstance>;
  /** Free/total VRAM for the resolved backend (absent on CPU-only builds). */
  getVramState?(): Promise<{ total: number; used: number; free: number }>;
};

type LlamaModelInstance = {
  createContext(options?: Record<string, unknown>): Promise<LlamaContextInstance>;
  /**
   * A separate evaluator for `embedTexts`.
   *
   * Optional in the type because a test double (and any older build) may not have it; the
   * adapter refuses with a clear message when it is missing rather than calling `undefined`.
   */
  createEmbeddingContext?(options?: Record<string, unknown>): Promise<LlamaEmbeddingContextInstance>;
  dispose(): Promise<void>;
};

/** The slice of node-llama-cpp's `LlamaEmbeddingContext` the adapter needs. */
type LlamaEmbeddingContextInstance = {
  getEmbeddingFor(input: string): Promise<{ vector: readonly number[] }>;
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

/**
 * The subset of node-llama-cpp's `LlamaChatResponseChunk` the adapter reads.
 *
 * Chunks with `type: undefined` belong to the main response; `type: 'segment'`
 * chunks carry reasoning (`thought`) or out-of-band commentary (`comment`) that
 * the library deliberately keeps out of the main response text.
 * `segmentStartTime` / `segmentEndTime` mark the first and last chunk of a
 * segment (they can arrive on chunks with empty text).
 */
type LlamaChatResponseChunk = {
  type?: 'segment';
  segmentType?: 'thought' | 'comment';
  text: string;
  segmentStartTime?: unknown;
  segmentEndTime?: unknown;
};

/**
 * Thrown from a function handler to stop generation at the call.
 *
 * node-llama-cpp invokes handlers itself and would otherwise run the tool inside the engine. The
 * Studio's loop owns approval, reporting and dispatch, so the handler captures the call and aborts
 * the generation; the adapter turns the thrown signal into a neutral tool call.
 */
class LlamaToolCallSignal extends Error {
  constructor(
    readonly toolName: string,
    readonly params: Record<string, unknown>,
  ) {
    super(`llama.cpp tool call: ${toolName}`);
  }
}

/** The `functions` map node-llama-cpp expects, one handler per neutral tool. */
function toolFunctions(tools: unknown[]): Record<string, unknown> {
  const functions: Record<string, unknown> = {};
  for (const tool of tools) {
    const fn = (tool as { function?: { name?: unknown; description?: unknown; parameters?: unknown } }).function;
    if (typeof fn?.name !== 'string' || !fn.name) continue;
    functions[fn.name] = {
      ...(typeof fn.description === 'string' ? { description: fn.description } : {}),
      ...(fn.parameters && typeof fn.parameters === 'object' ? { params: fn.parameters } : {}),
      handler: (params: unknown) => {
        throw new LlamaToolCallSignal(
          fn.name as string,
          params && typeof params === 'object' && !Array.isArray(params) ? (params as Record<string, unknown>) : {},
        );
      },
    };
  }
  return functions;
}

/**
 * Build the chat history for a tool round.
 *
 * The engine's function-call history is internal to a session, and this adapter creates a fresh
 * session per round so the Studio's approval gate can sit between calls. The previous call and its
 * result therefore travel as plain turns: the model still sees what it asked and what came back,
 * and the next round can either call another tool or answer.
 */
function toolRoundHistory(messages: ToolRoundMessage[]): {
  history: Array<Record<string, unknown>>;
  prompt: string;
} {
  const last = messages[messages.length - 1];
  const prompt =
    last?.role === 'tool'
      ? `Tool result (${last.name ?? 'tool'}): ${last.content ?? ''}`
      : (last?.content ?? 'Continue.');

  const history: Array<Record<string, unknown>> = [];
  for (const message of messages.slice(0, -1)) {
    if (message.role === 'system') {
      history.push({ type: 'system', text: message.content ?? '' });
    } else if (message.role === 'user') {
      history.push({ type: 'user', text: message.content ?? '' });
    } else if (message.role === 'tool') {
      history.push({ type: 'user', text: `Tool result (${message.name ?? 'tool'}): ${message.content ?? ''}` });
    } else {
      const calls = (message.toolCalls ?? []).map((call) => `[tool call ${call.name} ${call.arguments}]`).join('\n');
      history.push({
        type: 'model',
        response: [message.content ?? '', calls].filter(Boolean),
      });
    }
  }
  return { history, prompt };
}

/**
 * Delimiters used when relaying a model's chain of thought to the client.
 *
 * `<think>…</think>` is the convention these models use in their own chat
 * templates (the Qwen 3.5 template parses the reasoning back out of assistant
 * messages), so reasoning that ends up stored as chat history round-trips
 * through the model's expected format instead of looking like a plain reply.
 */
const REASONING_OPEN = '<think>\n';
const REASONING_CLOSE = '\n</think>';

export class LlamaCppAdapter extends BaseRuntimeAdapter implements TextAdapter, EmbedCapableAdapter {
  readonly type = 'llama-cpp' as const;
  private readonly modelsDir: string;
  /**
   * Extra, **read-only** roots scanned after the primary one — the shipped `defaults/models/text`.
   *
   * A second root rather than a copy: weights are gigabytes, and linking them in would either
   * duplicate them or depend on symlink privileges. The primary root always wins on a name
   * collision, so a model somebody downloaded shadows the bundled one of the same name.
   */
  private readonly extraModelsDirs: readonly string[];
  /** Cached node-llama-cpp module (native import is expensive). */
  private _module: LlamaCppModule | null = null;
  /** Cached `Llama` instance — binary resolution is expensive and repeatable. */
  private _llama: LlamaInstance | null = null;
  /**
   * In-flight engine resolution. Shared by the startup warm-up and the first
   * load so a slow (or forked-test-wedged) `getLlama()` runs at most once.
   */
  private _engine: Promise<LlamaInstance> | null = null;
  /**
   * Current GPU selection for `getLlama()`. Stays `'auto'` unless a load ran
   * out of accelerator memory, in which case the runtime falls back to
   * CPU-only inference for the rest of the process lifetime.
   */
  private _gpuMode: 'auto' | 'cpu' = 'auto';
  private _activeModelId: string | null = null;
  /**
   * Files in the folder that are not models, with the reason (`ggufRoles.ts`).
   *
   * Reported by `getStatus` so the panel can say why a projector or a diffusion model is not in the list
   * instead of the file vanishing without explanation.
   */
  private _excluded: ExcludedModelFile[] = [];
  /**
   * Model ids whose engine rejected their architecture, with the architecture.
   *
   * A field rather than something derived at scan time: `getModels()` rebuilds the list from disk on every
   * poll, so a fact learned at load has to live outside it — and a later successful load clears it.
   */
  private readonly _unsupported = new Map<string, string>();
  /** Model currently being loaded (drives `status: 'loading'` in listings). */
  private _loadingModelId: string | null = null;
  private _session: LlamaSession | null = null;
  private _model: LlamaModelInstance | null = null;
  private _context: LlamaContextInstance | null = null;
  /** The context window the live context was created with (tokens), or null while unloaded. */
  private _contextSize: number | null = null;
  /** The model's declared `<arch>.context_length`, the hard ceiling for resize requests. */
  private _declaredContextSize: number | null = null;
  /**
   * The embedding evaluator, when `embedTexts` has been used.
   *
   * A **second** model instance rather than another context on the chat model: the chat model is
   * disposed by Unload and by every load of a different model, and an embedding evaluator sharing
   * that instance would die with it mid-index. The cost is real (a chat GGUF used for both is
   * resident twice), which is why it is created only on demand and disposed by `unloadModel` and
   * `disconnect`.
   */
  private _embedder: {
    modelId: string;
    model: LlamaModelInstance;
    context: LlamaEmbeddingContextInstance;
  } | null = null;
  /**
   * Serialization queue: node-llama-cpp evaluates one prompt per sequence, and
   * load/unload must never interleave with a running generation.
   */
  private _queue: Promise<unknown> = Promise.resolve();

  constructor(modelsDir?: string, extraModelsDirs: readonly string[] = []) {
    // No external endpoint; the model files live on this machine.
    super('built-in: node-llama-cpp');
    this.modelsDir = modelsDir ?? defaultModelsDir('text');
    this.extraModelsDirs = extraModelsDirs;
    this._gpuMode = preferredGpuMode();
    if (this._gpuMode === 'cpu') {
      log.info('TEXT_LLAMA_GPU requested CPU-only inference');
    }
  }

  /** Every root scanned for `.gguf` files, primary first. */
  private get modelsDirs(): string[] {
    return [this.modelsDir, ...this.extraModelsDirs];
  }

  /** The on-disk path of a model id, in whichever root holds it. */
  private modelPath(file: string): string | undefined {
    return this.modelsDirs.map((dir) => join(dir, file)).find((path) => existsSync(path));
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
      // Warm the native engine in the background. `getLlama()` validates a
      // prebuilt binary by forking a helper process (its output is suppressed
      // and its internal timeout is five minutes), so doing it now keeps that
      // wait off the user's first message.
      void this.module()
        .then((llamaCpp) => this.engine(llamaCpp))
        .catch((error: unknown) => {
          log.warn(`engine warm-up failed: ${errorMessage(error)}`);
        });
      return true;
    } catch (error) {
      log.error({ err: error }, 'LlamaCppAdapter connect failed:');
      this._connected = false;
      return false;
    }
  }

  async disconnect(): Promise<void> {
    await this.unloadModel();
    this._connected = false;
    // Drop the native instance too; the next load re-initializes it.
    this._llama = null;
    this._engine = null;
    this._module = null;
  }

  /** Resolves the native engine once, sharing the work with the warm-up. */
  private engine(llamaCpp: LlamaCppModule): Promise<LlamaInstance> {
    if (!this._engine) {
      this._engine = this.resolveEngine(llamaCpp).catch((error: unknown) => {
        // Don't cache a failure: the next load may retry.
        this._engine = null;
        throw error;
      });
    }
    return this._engine;
  }

  /**
   * Resolves the engine, preferring the GPU but bounded by
   * `TEXT_ENGINE_TIMEOUT_MS` and falling back to CPU-only inference.
   *
   * The GPU attempt can be *silently* slow: node-llama-cpp validates the
   * prebuilt GPU binary by forking a helper process with a hard-coded five
   * minute timeout and suppresses its output, so a helper that never reports
   * back leaves the first chat looking hung. See `engineTimeoutMs`.
   */
  private async resolveEngine(llamaCpp: LlamaCppModule): Promise<LlamaInstance> {
    const timeoutMs = engineTimeoutMs();

    const attempt = (gpu: 'auto' | false): Promise<LlamaInstance> => {
      const startedAt = Date.now();
      const notice = setInterval(() => {
        log.info(
          `still resolving the engine after ${Math.round((Date.now() - startedAt) / 1000)}s ` +
            `(gpu=${gpu === false ? 'cpu' : 'auto'}) — the first run may be validating/downloading binaries`,
        );
      }, ENGINE_NOTICE_MS);
      return llamaCpp
        .getLlama({ gpu, progressLogs: true })
        .then((engine) => {
          log.info(
            `engine ready in ${Date.now() - startedAt}ms ` +
              `(backend=${engine.gpu ?? (gpu === false ? 'cpu' : 'auto')})`,
          );
          return engine;
        })
        .finally(() => clearInterval(notice));
    };

    const bounded = (promise: Promise<LlamaInstance>): Promise<LlamaInstance> =>
      Promise.race([
        promise,
        new Promise<never>((_resolve, reject) => {
          const timer = setTimeout(
            () =>
              reject(
                new Error(
                  `llama.cpp engine resolution exceeded ${Math.round(timeoutMs / 1000)}s ` +
                    '(a stalled GPU binary validation or a slow first-run download)',
                ),
              ),
            timeoutMs,
          );
          void promise.then(
            () => clearTimeout(timer),
            () => clearTimeout(timer),
          );
        }),
      ]);

    const candidates: Array<'auto' | false> = this._gpuMode === 'auto' ? ['auto', false] : [false];
    let lastError: unknown = new Error('llama.cpp engine resolution failed');

    for (const gpu of candidates) {
      try {
        this._llama = await bounded(attempt(gpu));
        return this._llama;
      } catch (error) {
        lastError = error;
        if (gpu !== false) {
          log.warn(`GPU engine unavailable (${errorMessage(error)}) — retrying with CPU-only inference`);
          this._gpuMode = 'cpu';
        }
      }
    }

    throw lastError;
  }

  async getStatus(): Promise<RuntimeStatus> {
    const models = await this.getModels();
    return {
      type: this.type,
      connected: this._connected,
      endpoint: 'Built-in (node-llama-cpp)',
      // The engine version, so the panel can name what is too old when a model needs more.
      version: engineVersion(),
      models,
      // What else is in the folder, and why it is not a model. Scanned by `getModels` above, so this
      // costs nothing extra: the panel shows the answer instead of the file silently disappearing.
      ...(this._excluded.length > 0 ? { excluded: [...this._excluded] } : {}),
    };
  }

  async getModels(): Promise<Model[]> {
    // Every root, primary first, so a downloaded copy shadows a bundled one of the same name.
    const files: Array<{ file: string; localPath: string; bundled: boolean }> = [];
    const seen = new Set<string>();
    for (const [index, dir] of this.modelsDirs.entries()) {
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir).filter((entry) => entry.toLowerCase().endsWith('.gguf'))) {
        if (seen.has(file)) continue;
        seen.add(file);
        // Past the first root is the bundle, and the panel says so rather than offering a delete the
        // server would refuse.
        files.push({ file, localPath: join(dir, file), bundled: index > 0 });
      }
    }

    // Every file gets a role from its own header (`ggufRoles.ts`): a chat model, an embedding model, or
    // an attachment that must not be listed as either. This folder proves why — it holds a BERT-family
    // embedder, a Wan video model, a Qwen-Image file with no architecture at all, one projector and three
    // MTP draft heads beside eighteen chat models.
    const scanned = files.map(({ file, localPath, bundled }) => {
      const facts = ggufFacts(localPath);
      const verdict = classifyGguf({
        fileName: file,
        ...(facts.architecture !== undefined ? { architecture: facts.architecture } : {}),
        hasLanguageModelKeys: facts.hasLanguageModelKeys,
        parsed: facts.parsed,
      });
      return { file, localPath, bundled, facts, verdict };
    });

    const chats = scanned.filter((entry) => entry.verdict.role === 'chat');
    this._excluded = scanned.flatMap((entry): ExcludedModelFile[] => {
      const { role } = entry.verdict;
      if (role === 'chat' || role === 'embedding') return [];
      // A projector or draft head that names a model installed here belongs to it, and the panel shows it
      // on that model ("vision projector: mmproj-…"). An orphan is reported as an orphan rather than
      // silently dropped — the install that prompted this had a projector for a model it did not have.
      const parent = entry.verdict.parentHint
        ? chats.find((chat) => matchesParent(entry.verdict.parentHint ?? '', chat.file))
        : undefined;
      return [
        {
          file: entry.file,
          role,
          reason: entry.verdict.reason,
          ...(parent ? { parentId: parent.file } : {}),
        },
      ];
    });

    this._models = scanned.flatMap(({ file, localPath, bundled, facts, verdict }): TextModel[] => {
      if (verdict.role !== 'chat' && verdict.role !== 'embedding') return [];
      let size = 0;
      try {
        size = statSync(localPath).size;
      } catch {
        // File vanished mid-scan.
      }
      const attachments = this._excluded.filter((entry) => entry.parentId === file);
      // Shorter name first: a duplicate download (`…-Q4_0-2.gguf`) loses to its canonical twin, so the
      // attachment reported on the model is the one a person would name.
      const canonical = (role: 'projector' | 'draft') =>
        attachments.filter((entry) => entry.role === role).sort((a, b) => a.file.length - b.file.length)[0];
      const projector = canonical('projector');
      const draft = canonical('draft');
      const status = this._activeModelId === file ? 'loaded' : this._loadingModelId === file ? 'loading' : 'unloaded';
      return [
        {
          id: file,
          name: file.replace(/\.gguf$/i, ''),
          modality: 'text',
          // `embedding` is what keeps a BERT-family file out of the chat pickers while the vector index
          // still offers it. The role comes from the architecture, never from the file name.
          type: verdict.role === 'embedding' ? 'embedding' : 'chat',
          status,
          runtime: this.type,
          ...(verdict.role === 'embedding' ? {} : { supportsStreaming: true }),
          source: 'huggingface',
          localPath,
          ...(bundled ? { bundled: true } : {}),
          metadata: {
            fileSize: size,
            quantization: quantizationForFileName(file),
            engine: 'node-llama-cpp',
            ...(facts.architecture !== undefined ? { architecture: facts.architecture } : {}),
            ...(this._unsupported.has(file) ? { unsupportedArchitecture: this._unsupported.get(file) } : {}),
            ...(projector ? { mmprojFile: projector.file } : {}),
            ...(draft ? { draftFile: draft.file } : {}),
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
  private async loadModelLocked(modelId: string, desiredContextSize?: number): Promise<boolean> {
    await this.unloadModelLocked();

    const target = this.modelPath(modelId);
    if (!target || !modelId.toLowerCase().endsWith('.gguf')) {
      throw new Error(`Model file not found: ${modelId} (expected a .gguf in ${this.modelsDirs.join(' or ')})`);
    }

    this._loadingModelId = modelId;
    this.emitModelStatus({ runtime: this.type, modelId, state: 'loading' });
    const loadStartedAt = Date.now();
    // Log both ends of the load: the terminal is the only server-side trace, so
    // without this a slow (or wedged) load is indistinguishable from a chat
    // request that never arrived.
    log.info(`loading '${modelId}'…`);
    try {
      const moduleStartedAt = Date.now();
      const llamaCpp = await this.module();
      log.info(`native engine module imported in ${Date.now() - moduleStartedAt}ms`);
      const { model, context, contextSize } = await this.loadWithWatchdog(modelId, () =>
        this.loadRuntime(llamaCpp, modelId, target, desiredContextSize),
      );
      const session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() });

      this._session = session;
      this._model = model;
      this._context = context;
      this._contextSize = contextSize;
      this._declaredContextSize = ggufFacts(target).contextLength ?? null;
      this._activeModelId = modelId;
      this._connected = true;
      log.info(
        `loaded '${modelId}' in ${Date.now() - loadStartedAt}ms ` + `(${this._gpuMode === 'cpu' ? 'CPU-only' : 'GPU'})`,
      );
      this._unsupported.delete(modelId);
      this.emitModelStatus({ runtime: this.type, modelId, state: 'loaded' });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // An architecture this build was never compiled with is not a corrupt file: it is newer than the
      // engine, and the answer is a different runtime rather than a retry. Distinguished here so the
      // panel (and the API) can say exactly that. Every other failure keeps its own message.
      const unsupported = unsupportedArchitectureError(modelId, message, engineVersion());
      if (unsupported) this._unsupported.set(modelId, unsupported.architecture);
      this.emitModelStatus({
        runtime: this.type,
        modelId,
        state: 'error',
        message: unsupported ? unsupported.error.message : message,
      });
      if (unsupported) throw unsupported.error;
      // Give the propagated error model context: raw native messages like
      // "Failed to create context" are meaningless to the client otherwise.
      throw error instanceof Error ? new Error(`Failed to load '${modelId}' on llama.cpp: ${message}`) : error;
    } finally {
      this._loadingModelId = null;
    }
  }

  /**
   * Runs a model load under a watchdog so a stalled native call cannot wedge the
   * whole adapter (see `runExclusive`: a load that never returns also blocks
   * every later chat). The native work cannot be cancelled, so if it completes
   * *after* the watchdog fired, its weights are disposed instead of leaking for
   * the rest of the process lifetime.
   */
  private async loadWithWatchdog(
    modelId: string,
    load: () => Promise<{ model: LlamaModelInstance; context: LlamaContextInstance; contextSize: number }>,
  ): Promise<{ model: LlamaModelInstance; context: LlamaContextInstance; contextSize: number }> {
    const timeoutMs = loadTimeoutMs();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = load();
    const watchdog = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(
          new Error(
            `llama.cpp stalled while loading '${modelId}' (no result after ` +
              `${Math.round(timeoutMs / 1000)}s) — the GPU may be out of memory or its driver wedged. ` +
              'Free VRAM or pick a smaller model and retry (TEXT_LOAD_TIMEOUT_MS tunes this limit)',
          ),
        );
      }, timeoutMs);
    });

    try {
      return await Promise.race([pending, watchdog]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (timedOut) {
        void pending.then(
          async (late) => {
            try {
              await late.context.dispose();
            } catch {
              // Context may already be gone.
            }
            try {
              await late.model.dispose();
            } catch {
              // Model may already be gone.
            }
          },
          () => undefined,
        );
      }
    }
  }

  /**
   * Loads the model and creates its context, retrying once on CPU-only
   * inference when the accelerator can't serve the load — either because it ran
   * out of memory (e.g. Vulkan "unable to allocate buffer") or because the load
   * *froze* (no progress for `TEXT_LOAD_STALL_MS`). Both were observed in the
   * wild, and both used to leave the panel waiting forever with no tokens.
   * The CPU fallback is sticky: later loads reuse it instead of failing again.
   */
  private async loadRuntime(
    llamaCpp: LlamaCppModule,
    modelId: string,
    modelPath: string,
    desiredContextSize?: number,
  ): Promise<{ model: LlamaModelInstance; context: LlamaContextInstance; contextSize: number }> {
    /** One attempt, watched for stalls (progress-based, see `loadStallMs`). */
    const attempt = async (): Promise<{
      model: LlamaModelInstance;
      context: LlamaContextInstance;
      contextSize: number;
    }> => {
      const controller = new AbortController();
      const stallMs = loadStallMs();
      let lastProgressAt = Date.now();
      const stallTimer = setInterval(() => {
        if (Date.now() - lastProgressAt < stallMs) return;
        clearInterval(stallTimer);
        log.warn(`'${modelId}': no load progress for ${Math.round(stallMs / 1000)}s — aborting this attempt`);
        controller.abort(new LoadStallError(`llama.cpp load of '${modelId}' stalled`));
      }, 1000);

      try {
        return await this.initContext(llamaCpp, modelId, modelPath, desiredContextSize, {
          signal: controller.signal,
          onProgress: () => {
            lastProgressAt = Date.now();
          },
        });
      } finally {
        clearInterval(stallTimer);
      }
    };

    try {
      return await attempt();
    } catch (error) {
      if (this._gpuMode === 'auto' && (isMemoryError(error) || isLoadStall(error))) {
        log.warn(
          `'${modelId}' could not be loaded on the GPU (${errorMessage(error)}) — retrying with CPU-only inference`,
        );
        this._gpuMode = 'cpu';
        // Drop the GPU engine *and* its cached resolution so the retry builds a
        // CPU-only instance (`engine()` resolves with `gpu: false`).
        this._llama = null;
        this._engine = null;
        // A stalled GPU attempt is a *frozen* native call: it cannot be joined,
        // so the CPU retry runs alongside it and is expected to finish first.
        return attempt();
      }
      throw error;
    }
  }

  /** Single attempt: resolve/initialize the runtime, load model, create context. */
  private async initContext(
    llamaCpp: LlamaCppModule,
    modelId: string,
    modelPath: string,
    desiredContextSize: number | undefined,
    watch: { signal: AbortSignal; onProgress: () => void },
  ): Promise<{ model: LlamaModelInstance; context: LlamaContextInstance; contextSize: number }> {
    if (!this._llama) {
      // First call resolves/validates (and may download) the native binary and
      // is shared with the startup warm-up — see `engine()`.
      this._llama = await this.engine(llamaCpp);
      // GPU pressure is the usual reason a load is slow or has to fall back to
      // the CPU, so surface it before the weights are touched.
      try {
        const vram = await this._llama.getVramState?.();
        if (vram) {
          const mib = (bytes: number) => Math.round(bytes / 1048576);
          log.info(`VRAM free ${mib(vram.free)} MiB of ${mib(vram.total)} MiB`);
        }
      } catch {
        // Not available on every backend.
      }
    }
    const weightsStartedAt = Date.now();
    const model = await this._llama.loadModel({
      modelPath,
      onLoadProgress: watch.onProgress,
      loadSignal: watch.signal,
    });
    log.info(`weights for '${modelId}' loaded in ${Date.now() - weightsStartedAt}ms`);
    try {
      const contextStartedAt = Date.now();
      // Size the window from the GGUF header (clamped), not from a fixed guess: agent tool rounds
      // document every callable function in the prompt, and the old flat 4096 could not fit a
      // well-equipped agent's tool table at all. An explicit request (chat Parameters or the
      // agent's Configure field) may go beyond the default ceiling, up to the model's own limit.
      const facts = ggufFacts(modelPath);
      const declared = facts.contextLength;
      const declaredWindow = declared !== undefined && declared > 0 ? declared : undefined;
      const defaultWindow =
        declaredWindow !== undefined
          ? Math.min(Math.max(declaredWindow, DEFAULT_CONTEXT_SIZE), MAX_CONTEXT_SIZE)
          : DEFAULT_CONTEXT_SIZE;
      const requested = desiredContextSize ?? defaultWindow;
      const ceiling = declaredWindow ?? MAX_CONTEXT_SIZE;
      const contextSize = Math.min(Math.max(requested, DEFAULT_CONTEXT_SIZE), ceiling);
      const context = await model.createContext({ contextSize });
      log.info(`context ready in ${Date.now() - contextStartedAt}ms (contextSize=${contextSize})`);
      return { model, context, contextSize };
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

  /**
   * Sentence embeddings from a local GGUF, in order.
   *
   * The load runs inside the adapter's serialisation queue (a load must never interleave with a
   * chat load/unload), but the embedding loop runs **outside** it: it uses its own model instance
   * and context, so a long index does not block chat, and a chat generation does not block the
   * index. Anything node-llama-cpp cannot do — a build with no `createEmbeddingContext`, a model
   * that refuses to load — surfaces as an error rather than an empty vector, which would be
   * indexed as if it were a valid embedding.
   */
  async embedTexts(modelId: string, texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];
    signal?.throwIfAborted();

    // A chat model has no pooling head, so `createEmbeddingContext` would either fail deep in the native
    // code or return vectors that mean nothing. Say which file is wrong instead — the classifier already
    // knows, and the answer is usually "you picked the 9B chat model in the vector dialog".
    const listed = this._models.find((model) => model.id === modelId);
    if (listed?.type === 'chat') {
      throw new Error(
        `'${modelId}' is a chat model, not an embedding model. Choose a file whose architecture is an ` +
          'encoder (for example an embeddinggemma GGUF) in the vector index settings.',
      );
    }

    const context = await this.runExclusive(() => this.embedderLocked(modelId));
    const vectors: number[][] = [];
    for (const text of texts) {
      signal?.throwIfAborted();
      const embedding = await context.getEmbeddingFor(text);
      const vector = Array.from(embedding.vector);
      if (vector.length === 0) {
        throw new Error(`llama.cpp returned an empty embedding for '${modelId}'`);
      }
      vectors.push(vector);
    }
    return vectors;
  }

  /** Load (or reuse) the embedding evaluator. Must run inside the queue. */
  private async embedderLocked(modelId: string): Promise<LlamaEmbeddingContextInstance> {
    if (this._embedder?.modelId === modelId) return this._embedder.context;
    await this.disposeEmbedderLocked();

    const target = this.modelPath(modelId);
    if (!target || !modelId.toLowerCase().endsWith('.gguf')) {
      throw new Error(
        `Embedding model file not found: ${modelId} (expected a .gguf in ${this.modelsDirs.join(' or ')})`,
      );
    }

    const llamaCpp = await this.module();
    const llama = await this.engine(llamaCpp);
    log.info(`loading embedding model '${modelId}'…`);
    const model = await llama.loadModel({ modelPath: target });
    if (!model.createEmbeddingContext) {
      try {
        await model.dispose();
      } catch {
        // Model may already be disposed.
      }
      throw new Error('This node-llama-cpp build has no embedding support (createEmbeddingContext is missing)');
    }
    try {
      // `"auto"` lets the library size the context to available memory; an embedding context
      // only ever holds one chunk, so it does not need the chat context's fixed size.
      const context = await model.createEmbeddingContext({ contextSize: 'auto' });
      this._embedder = { modelId, model, context };
      log.info(`embedding model '${modelId}' ready`);
      return context;
    } catch (error) {
      try {
        await model.dispose();
      } catch {
        // Model may already be disposed.
      }
      throw error;
    }
  }

  /** Release the embedding evaluator if one is resident. Must run inside the queue. */
  private async disposeEmbedderLocked(): Promise<void> {
    const embedder = this._embedder;
    if (!embedder) return;
    this._embedder = null;
    try {
      await embedder.context.dispose();
    } catch {
      // Context may already be disposed.
    }
    try {
      await embedder.model.dispose();
    } catch {
      // Model may already be disposed.
    }
  }

  /** Unload implementation that must run inside the queue (see `runExclusive`). */
  private async unloadModelLocked(): Promise<boolean> {
    const modelId = this._activeModelId;
    // Unload means "release this runtime's memory", so the embedder goes too — otherwise the
    // button leaves a second copy of the weights resident and the panel reports nothing loaded.
    await this.disposeEmbedderLocked();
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
    this._contextSize = null;
    this._declaredContextSize = null;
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

  private async ensureLoaded(modelId: string, contextSize?: number): Promise<void> {
    if (this._activeModelId === modelId && this._session) {
      if (contextSize !== undefined && contextSize !== this._contextSize) {
        await this.resizeContext(modelId, contextSize);
      }
      return;
    }
    await this.loadModelLocked(modelId, contextSize);
  }

  /**
   * Recreate the engine context at a different window size, keeping the weights resident.
   *
   * Runs inside the serialization queue (its callers are `chat`/`chatCompleteRound`, both already
   * queued), so nothing can evaluate against the context while it is swapped. This is what makes
   * the Parameters slider and the agent's Configure field real instead of decorative: the next
   * request against a different window pays one context allocation, not a model reload.
   */
  private async resizeContext(modelId: string, contextSize: number): Promise<void> {
    const model = this._model;
    const llamaCpp = await this.module();
    try {
      this._session?.dispose({ disposeSequence: true });
    } catch {
      // Session may already be disposed.
    }
    this._session = null;
    try {
      await this._context?.dispose();
    } catch {
      // Context may already be disposed.
    }
    this._context = null;
    this._contextSize = null;
    if (!model) {
      throw new Error('llama.cpp model not available — the context cannot be resized');
    }
    // Clamp the request the same way the initial load does: never below the historical floor and
    // never above what the model itself declares.
    const ceiling = this._declaredContextSize ?? MAX_CONTEXT_SIZE;
    const clamped = Math.min(Math.max(contextSize, DEFAULT_CONTEXT_SIZE), ceiling);
    const context = await model.createContext({ contextSize: clamped });
    this._context = context;
    this._contextSize = clamped;
    this._session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() });
    log.info(`'${modelId}': context resized to ${clamped} tokens`);
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
    signal?: AbortSignal,
  ): Promise<string> {
    return this.runExclusive(async () => {
      await this.ensureLoaded(modelId, params.contextLength);
      if (!this._session) {
        throw new Error('llama.cpp session not available — the model may have failed to load');
      }
      return this.generate(modelId, messages, params, onToken, onUsage, signal);
    });
  }

  /**
   * One tool-calling round using the engine's function grammar.
   *
   * The handler throws `LlamaToolCallSignal` instead of running the tool, which aborts generation
   * and hands the call back to the Studio. A fresh session per round means the next call starts
   * with a clean history built from the neutral messages, so an approval gate can sit between
   * calls without the engine ever executing one.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    return this.runExclusive(async () => {
      await this.ensureLoaded(modelId, params.contextLength);
      if (!this._context) {
        throw new Error('llama.cpp context not available — the model may have failed to load');
      }

      const llamaCpp = await this.module();
      const functions = toolFunctions(tools ?? []);
      if (Object.keys(functions).length === 0) {
        throw new Error('No tools were provided for this llama.cpp tool round.');
      }

      // The context holds exactly one sequence, and the plain-chat session owns it. Release the
      // base session first — nothing of it survives a round anyway (`generate` rewrites the chat
      // history on every call) — so the tool session can take the sequence. Without this,
      // `context.getSequence()` fails with "No sequences left".
      const context = this._context;
      const baseSession = this._session;
      if (!baseSession) {
        throw new Error('llama.cpp session not available — the model may have failed to load');
      }
      try {
        baseSession.dispose({ disposeSequence: true });
      } catch {
        // Session may already be disposed.
      }
      this._session = null;

      const { history, prompt } = toolRoundHistory(messages);
      history.push({ type: 'user', text: prompt });

      // `LlamaChat` (not `LlamaChatSession`) is what makes the round answerable twice over: it
      // forwards `onResponseChunk` — reasoning segments included — and it hands finished function
      // calls back instead of invoking their handlers, so the Studio's approval gate stays between
      // the call and the tool.
      let toolChat: LlamaToolChat | null = null;

      try {
        toolChat = new llamaCpp.LlamaChat({ contextSequence: context.getSequence() });

        // Mirror `generate`'s stream relay: reasoning segments are wrapped in the models' own
        // `<think>` markers and forwarded live when the caller gave a token callback, while the same
        // text is captured for the stored reply.
        let reasoning = '';
        let reasoningOpen = false;
        const generationOptions: Record<string, unknown> = {
          functions,
          documentFunctionParams: true,
          maxParallelFunctionCalls: 1,
          onResponseChunk: (chunk: LlamaChatResponseChunk) => {
            const text = chunk.text ?? '';
            if (chunk.type !== 'segment') {
              if (reasoningOpen) {
                reasoningOpen = false;
                onToken?.(REASONING_CLOSE);
              }
              if (text) onToken?.(text);
              return;
            }
            if (chunk.segmentType !== 'thought') {
              if (text) onToken?.(text);
              return;
            }
            if (!reasoningOpen && (chunk.segmentStartTime !== undefined || text)) {
              reasoningOpen = true;
              onToken?.(REASONING_OPEN);
            }
            if (text) {
              reasoning += text;
              onToken?.(text);
            }
            if (reasoningOpen && chunk.segmentEndTime !== undefined) {
              reasoningOpen = false;
              onToken?.(REASONING_CLOSE);
            }
          },
        };
        if (params.temperature !== undefined) generationOptions.temperature = params.temperature;
        if (params.topK !== undefined) generationOptions.topK = params.topK;
        if (params.topP !== undefined) generationOptions.topP = params.topP;
        if (params.maxTokens !== undefined) generationOptions.maxTokens = params.maxTokens;
        if (params.seed !== undefined) generationOptions.seed = params.seed;
        if (params.stop && params.stop.length > 0) generationOptions.customStopTriggers = params.stop;
        if (signal) {
          generationOptions.signal = signal;
          generationOptions.stopOnAbortSignal = true;
        }

        const result = await toolChat.generateResponse(history, generationOptions);

        // The engine stops after the (single) call and hands it back; the Studio dispatches it.
        const calls = result.functionCalls ?? [];
        const first = calls[0];
        if (first) {
          return {
            message: {
              role: 'assistant',
              content: '',
              toolCalls: [
                {
                  id: `llama-${first.functionName}-${Date.now()}`,
                  name: first.functionName,
                  arguments: JSON.stringify(first.params ?? {}),
                },
              ],
            },
            streamed: Boolean(onToken),
          };
        }

        const content = result.response ?? '';
        const reply = reasoning.trim()
          ? `${REASONING_OPEN}${reasoning.trimEnd()}${REASONING_CLOSE}\n${content}`
          : content;
        return { message: { role: 'assistant', content: reply }, streamed: Boolean(onToken) };
      } catch (error) {
        if (error instanceof LlamaToolCallSignal) {
          return {
            message: {
              role: 'assistant',
              content: '',
              toolCalls: [
                {
                  id: `llama-${error.toolName}-${Date.now()}`,
                  name: error.toolName,
                  arguments: JSON.stringify(error.params),
                },
              ],
            },
            streamed: Boolean(onToken),
          };
        }
        throw error;
      } finally {
        try {
          toolChat?.dispose({ disposeSequence: true });
        } catch {
          // The chat may already be disposed by an abort.
        }
        // Rebuild the plain-chat session on a fresh sequence so the next chat or tool round starts
        // clean. Left null on failure: the next call reloads the model.
        if (this._context === context && this._activeModelId === modelId) {
          try {
            this._session = new llamaCpp.LlamaChatSession({ contextSequence: context.getSequence() });
          } catch (error) {
            log.warn(`Could not recreate the llama.cpp chat session after a tool round: ${errorMessage(error)}`);
            this._session = null;
          }
        }
      }
    });
  }

  /** Prompt execution (must run inside the queue). */
  private async generate(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
    signal?: AbortSignal,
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
      if (mapped[i]?.role === 'user') {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex === -1) {
      throw new Error('No user message in the request — nothing to generate a reply to');
    }
    const finalUserMessage = mapped[lastUserIndex];
    if (!finalUserMessage) {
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
      if (!message) continue;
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

    // Reason-over-`onTextChunk`: v3 reports the *main* response (and only that)
    // through `onTextChunk`/`prompt()`. Reasoning models emit their chain of
    // thought as `thought` segments, so watching the main response alone left
    // the chat panel silent for the entire reasoning phase — and when the token
    // budget ran out mid-thought, `prompt()` resolved to "" and the client got
    // an empty reply. `onResponseChunk` sees every generated chunk, so the
    // client always streams what the model is actually producing.
    let mainText = '';
    let reasoning = '';
    let commentary = '';
    let reasoningOpen = false;
    // node-llama-cpp reports the generated tokens on every chunk. Summing them
    // (main response, reasoning and commentary) gives an exact completion count
    // for the Dashboard's token/throughput figures; prompt tokens are unavailable
    // without approximating the chat template, so they are left unreported.
    let generatedTokens = 0;
    // Assigned below, once the watchdog timer exists; every chunk pushes the
    // idle deadline out so only *silent* generations are killed.
    let resetIdleWatchdog: () => void = () => {};
    const startedAt = Date.now();
    let firstOutputAt = 0;

    log.info(
      `'${modelId}': generating from ${mapped.length} message(s)` +
        (params.maxTokens !== undefined ? `, maxTokens=${params.maxTokens}` : ''),
    );

    generationOptions.onResponseChunk = (chunk: LlamaChatResponseChunk): void => {
      const text = chunk.text ?? '';
      // The installed type union does not expose `tokens` on every member, but the
      // runtime chunks carry them; read defensively rather than casting the chunk.
      const chunkTokens = (chunk as { tokens?: unknown[] }).tokens;
      generatedTokens += Array.isArray(chunkTokens) ? chunkTokens.length : 0;
      resetIdleWatchdog();
      if (text && !firstOutputAt) firstOutputAt = Date.now() - startedAt;

      if (chunk.type !== 'segment') {
        // A segment that ends without a `segmentEndTime` (aborted generation,
        // template quirks) would otherwise leave the block unclosed.
        if (reasoningOpen) {
          reasoningOpen = false;
          onToken?.(REASONING_CLOSE);
        }
        if (text) {
          mainText += text;
          onToken?.(text);
        }
        return;
      }

      if (chunk.segmentType !== 'thought') {
        // Comments are generated text too (gpt-oss-style models emit them
        // outside the main response) — stream them so the panel stays alive,
        // but keep them out of the reply unless nothing else was produced.
        if (text) {
          commentary += text;
          onToken?.(text);
        }
        return;
      }

      if (!reasoningOpen && (chunk.segmentStartTime !== undefined || text)) {
        reasoningOpen = true;
        onToken?.(REASONING_OPEN);
      }
      if (text) {
        reasoning += text;
        onToken?.(text);
      }
      if (reasoningOpen && chunk.segmentEndTime !== undefined) {
        reasoningOpen = false;
        onToken?.(REASONING_CLOSE);
      }
    };

    // Combine the caller's signal (client disconnect / stop) with the idle
    // watchdog above, so a wedged generation surfaces as an error instead of
    // holding the session (and its internal evaluation lock) forever.
    const controller = new AbortController();
    const abort = () => controller.abort();
    // Chat requests are queued, so the caller's signal can already be aborted
    // by the time generation starts (client disconnect / Stop button while a
    // previous request was still running). `addEventListener` does not fire for
    // an already-aborted signal, so check it explicitly — otherwise the aborted
    // request would still run to completion, burning CPU invisibly.
    if (signal?.aborted) {
      controller.abort();
    } else {
      signal?.addEventListener('abort', abort, { once: true });
    }
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // One-shot notice for a slow first chunk; cleared by the first chunk below.
    let noticeTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      noticeTimer = undefined;
      log.info(
        `'${modelId}': still evaluating — no output after ` +
          `${FIRST_OUTPUT_NOTICE_MS / 1000}s (a contended GPU, a partially offloaded model, ` +
          'or a long prompt can delay the first token)',
      );
    }, FIRST_OUTPUT_NOTICE_MS);
    const armWatchdog = () => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, generationTimeoutMs());
    };
    resetIdleWatchdog = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (noticeTimer !== undefined) {
        clearTimeout(noticeTimer);
        noticeTimer = undefined;
      }
      armWatchdog();
    };
    armWatchdog();

    try {
      const result = await session.prompt(finalUserMessage.content, {
        ...generationOptions,
        signal: controller.signal,
        stopOnAbortSignal: true,
      });
      if (timedOut) {
        throw new Error(generationTimeoutMessage(modelId));
      }
      // One line per request: answering "is anything happening?" from the
      // terminal beats guessing, and it makes an empty reply self-explanatory
      // (reply=0 with reasoning=n means the budget went to thinking).
      log.info(
        `'${modelId}': first output after ` +
          `${firstOutputAt ? `${firstOutputAt}ms` : 'never'} — reply=${result.length} chars, ` +
          `reasoning=${reasoning.length} chars, finished in ${Date.now() - startedAt}ms`,
      );
      // A healthy generation streams tokens; an empty reply means the model
      // produced nothing usable, which used to look like a silent client-side
      // hang. `prompt()` only returns the main response, so fall back to the
      // text we actually saw streaming before giving up.
      const reply = result.trim() ? result : mainText.trim() ? mainText : '';
      if (reply) {
        // Keep the chain of thought in the stored reply: the client separates the `<think>` block
        // out for display (`chatThinking.ts`) and keeps it collapsed for the user to open after the
        // answer has arrived, instead of it vanishing when streaming ends.
        if (reasoning.trim()) {
          return `${REASONING_OPEN}${reasoning.trimEnd()}${REASONING_CLOSE}\n${reply}`;
        }
        return reply;
      }

      // Reasoning models can spend the whole token budget thinking and never
      // reach a main response. Hand back the reasoning so the panel shows what
      // happened instead of an empty bubble (the budget is the user's knob).
      if (reasoning.trim()) {
        log.warn(
          `'${modelId}' produced no reply text — the token budget went entirely to reasoning; ` +
            'returning the reasoning (raise Max Tokens for a final answer)',
        );
        return `${REASONING_OPEN}${reasoning.trimEnd()}${REASONING_CLOSE}`;
      }

      // Same idea for wrappers that only produced out-of-band commentary
      // (gpt-oss / Harmony models) — the client already saw it stream, so it
      // must not end as an error.
      if (commentary.trim()) {
        return commentary.trim();
      }

      // The caller stopped the generation (client disconnect / Stop button), so
      // an empty partial reply is a legitimate outcome rather than a failure.
      if (controller.signal.aborted) {
        return result;
      }

      // Nothing was generated at all: a defective GGUF, a context that came up
      // broken (llama.cpp sometimes "recovers" from a VRAM allocation failure
      // into a non-functional context), or a chat template that closes the turn
      // immediately. Fail loudly — silently completing with "" is what made
      // this look like a hung request on the client.
      throw new Error(
        `llama.cpp produced no output for '${modelId}' — the model file may be defective, ` +
          'the runtime context may be degraded, or the model was given no room to reply ' +
          '(try unloading/reloading the model, raising Max Tokens, or another model)',
      );
    } catch (error) {
      // A wedged evaluation aborts out of `prompt()` (nothing had streamed, so
      // there is no partial response to return) — report the watchdog rather
      // than a raw AbortError.
      if (timedOut) {
        throw new Error(generationTimeoutMessage(modelId));
      }
      throw error;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (noticeTimer !== undefined) clearTimeout(noticeTimer);
      signal?.removeEventListener('abort', abort);
      if (generatedTokens > 0) {
        onUsage?.({ completion: generatedTokens, total: generatedTokens });
      }
    }
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    return this.chat(
      modelId,
      [{ id: 'user', role: 'user', content: prompt, timestamp: new Date() }],
      params,
      onToken,
      onUsage,
    );
  }
}
