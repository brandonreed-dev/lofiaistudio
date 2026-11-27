import type {
  Model,
  RuntimeType,
  RuntimeStatus,
  Modality,
  TextGenerationParams,
  ImageGenerationParams,
  AudioParams,
  VideoGenerationParams,
  Model3DGenerationParams,
  ModelStatus,
  ChatMessage,
  ChatImageAttachment,
  GenerationTokenUsage,
} from '@lofiaistudio/shared';

/**
 * A runtime reporting the token counts it used for one request.
 *
 * Optional on every text method: a runtime that cannot report counts simply
 * never calls it, which the Dashboard renders as "not reported" rather than as
 * zero. Server-only (an adapter is never serialized to the browser).
 */
export type UsageListener = (usage: GenerationTokenUsage) => void;

// Base adapter interface that all runtime adapters must implement
export interface RuntimeAdapter {
  // Runtime identification
  readonly type: RuntimeType;
  readonly endpoint: string;

  // Connection management
  connect(): Promise<boolean>;
  disconnect(): Promise<void>;
  isConnected(): boolean;

  // Status and health
  getStatus(): Promise<RuntimeStatus>;

  // Model management
  getModels(): Promise<Model[]>;
  loadModel(modelId: string): Promise<boolean>;
  unloadModel(modelId: string): Promise<boolean>;

  // Modality support
  getSupportedModalities(): Modality[];

  /**
   * Optional model lifecycle events (implemented by BaseRuntimeAdapter) —
   * used by the WebSocket server to broadcast `model_status` frames.
   */
  onModelStatus?(listener: RuntimeModelStatusListener): () => void;
}

/**
 * Minimal contract for streaming chat.
 *
 * Both local `TextAdapter`s and cloud `CloudAdapter`s satisfy it, which lets one
 * handler serve local runtimes and cloud providers without wrapper objects. It lives
 * here rather than in the WebSocket layer because the chat routes need it too.
 */
export interface ChatCapableAdapter {
  chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    /** Reported token counts, when the runtime exposes them. */
    onUsage?: UsageListener,
    /** Aborted when the client disconnects or the request times out. */
    signal?: AbortSignal,
  ): Promise<string>;
}

/**
 * Narrow a generic adapter to the chat contract. Adapters that cannot chat
 * (image/audio/video/3D only) return `undefined`.
 */
export function asChatCapable(adapter: RuntimeAdapter): ChatCapableAdapter | undefined {
  return typeof (adapter as { chat?: unknown }).chat === 'function'
    ? (adapter as unknown as ChatCapableAdapter)
    : undefined;
}

/**
 * Answering a chat with image attachments.
 *
 * Optional on chat-capable adapters: a runtime whose protocol has no image shape simply does not
 * implement it, and the caller falls back to plain chat with a note that the images were not seen.
 */
export interface VisionCapableAdapter {
  chatWithImages(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    images: ChatImageAttachment[],
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
    signal?: AbortSignal,
  ): Promise<string>;
}

/** Narrow an adapter to the vision contract, or `undefined`. */
export function asVisionCapable(adapter: object | null | undefined): VisionCapableAdapter | undefined {
  return adapter && typeof (adapter as { chatWithImages?: unknown }).chatWithImages === 'function'
    ? (adapter as unknown as VisionCapableAdapter)
    : undefined;
}

/**
 * One turn in a tool-calling conversation, in a **runtime-neutral** shape.
 *
 * Every protocol this build speaks (Ollama's `/api/chat`, OpenAI's `chat/completions`) carries the same
 * three things under different names — the calls an assistant asked for, and the result of each call —
 * so the loop reads this shape and each adapter translates to and from its own wire format. Without it
 * the tool loop was typed to `OllamaAdapter` and its messages carried `tool_calls` / `tool_name`, which
 * is why tool calling could only ever run on Ollama.
 */
export interface ToolRoundMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string;
  /** An assistant turn: the calls the model asked for. `arguments` is the raw JSON string. */
  toolCalls?: Array<{ id?: string; name: string; arguments: string }>;
  /** A tool turn: which call it answers, and the tool's name. Ollama has no id, OpenAI requires one. */
  toolCallId?: string;
  name?: string;
}

/** What one model round answers: the message, and the token counts when the runtime reports them. */
export interface ToolRoundResult {
  message: ToolRoundMessage;
  usage?: GenerationTokenUsage;
  /**
   * True when the adapter streamed the reply itself (through `onToken`), so the tool loop must
   * not send the finished text a second time.
   */
  streamed?: boolean;
}

/**
 * Answering one tool-calling round.
 *
 * This is the contract `agentTools/runner` depends on — not `OllamaAdapter` — so a runtime that can
 * call tools is a *capability*, exactly like `asChatCapable` and `asEmbedCapable`. `asToolCapable` is
 * how a caller asks, and `allowTools` (the socket layer's decision) is that same question.
 *
 * `onToken` is optional and only meaningful to adapters that generate locally: the loop hands its
 * own token callback over, so the chain of thought and the reply can stream **while the round is
 * still generating** instead of arriving in one burst when it finishes. An adapter without a
 * streaming surface ignores it and the loop streams the finished text instead.
 */
export interface ToolCapableAdapter {
  chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    onToken?: (token: string) => void,
  ): Promise<ToolRoundResult>;
}

/**
 * Narrow an adapter (or an already-narrowed chat adapter) to the tool-round contract.
 *
 * Deliberately structural rather than `RuntimeAdapter`-typed: the group-chat orchestrator holds a
 * `ChatCapableAdapter` and the socket layer holds a `RuntimeAdapter`, and both need to ask the same
 * question without a cast at either call site.
 */
export function asToolCapable(adapter: object | null | undefined): ToolCapableAdapter | undefined {
  return adapter && typeof (adapter as { chatCompleteRound?: unknown }).chatCompleteRound === 'function'
    ? (adapter as unknown as ToolCapableAdapter)
    : undefined;
}

/**
 * Producing embeddings — the vector index's one runtime requirement.
 *
 * A **capability of a text model**, not a modality: `Modality` has no `embedding`
 * member, and adding one would have rippled through every model picker in the app for a
 * feature that only the Storage panel's vector half uses. An adapter implements this when
 * its wire protocol has an embeddings endpoint, and `asEmbedCapable` is how a caller asks
 * — so a runtime that cannot embed is simply absent from the list rather than offering a
 * collection that could never be built.
 *
 * `texts` is batched because both verified protocols take an array
 * (`POST /api/embed` and `POST /v1/embeddings`), and one request per chunk would be a
 * round trip per paragraph.
 */
export interface EmbedCapableAdapter {
  /**
   * Embed each text, in order.
   *
   * The answer must have exactly `texts.length` entries: a caller indexes the result
   * positionally against its chunks, so a short reply would silently attach embeddings to
   * the wrong text. An implementation that cannot satisfy that must throw instead.
   */
  embedTexts(modelId: string, texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

/** Narrow a generic adapter to the embedding contract, or `undefined`. */
export function asEmbedCapable(adapter: RuntimeAdapter): EmbedCapableAdapter | undefined {
  return typeof (adapter as { embedTexts?: unknown }).embedTexts === 'function'
    ? (adapter as unknown as EmbedCapableAdapter)
    : undefined;
}

// Text model adapter interface
export interface TextAdapter extends RuntimeAdapter {
  // Chat completion with streaming support
  chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string>;

  // Single completion
  complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string>;
}

// Image model adapter interface
export interface ImageAdapter extends RuntimeAdapter {
  // Text-to-image generation
  textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }>;

  // Image-to-image transformation
  imageToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: ImageGenerationParams,
  ): Promise<{ images: string[]; seeds: number[] }>;
}

/**
 * Speech-to-text.
 *
 * Split out of the old `AudioAdapter`, which required *both* directions: the qwen3
 * pair each implemented one and threw from the other, so nothing in the type said
 * which direction an adapter really supports.
 */
export interface SttAdapter extends RuntimeAdapter {
  transcribe(modelId: string, audioFile: string, params: AudioParams): Promise<{ text: string; duration: number }>;
}

/** Text-to-speech. See {@link SttAdapter} for why the two are separate. */
export interface TtsAdapter extends RuntimeAdapter {
  synthesize(
    modelId: string,
    text: string,
    params: AudioParams,
  ): Promise<{
    audioFile: string;
    duration: number;
    /** The voice actually used, when the engine has voices (Kokoro, SpeechT5). */
    voice?: string;
  }>;
}

// Video model adapter interface
export interface VideoAdapter extends RuntimeAdapter {
  // Text-to-video generation
  textToVideo(
    modelId: string,
    prompt: string,
    params: VideoGenerationParams,
    /** Optional negative prompt; runtimes without one ignore it. */
    negativePrompt?: string | null,
  ): Promise<{ videoFile: string; duration: number; frames: number }>;

  // Image-to-video generation
  imageToVideo(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: VideoGenerationParams,
  ): Promise<{ videoFile: string; duration: number; frames: number }>;
}

// 3D model adapter interface
export interface Model3DAdapter extends RuntimeAdapter {
  // Text-to-3D generation
  textTo3D(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: Model3DGenerationParams,
  ): Promise<{ modelFiles: string[]; seeds: number[] }>;

  // Image-to-3D generation
  imageTo3D(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    referenceImage: string,
    params: Model3DGenerationParams,
  ): Promise<{ modelFiles: string[]; seeds: number[] }>;
}

// ============================================
// Model lifecycle status events
// ============================================

/**
 * Emitted by adapters whenever a model starts/finishes loading (or fails) so
 * clients can show progress instead of a silent multi-second/minute wait.
 * Broadcast over `/ws` as `{ type: 'model_status', payload }`.
 *
 * `state` uses the shared `ModelStatus` union rather than a server-local copy,
 * so the frame the client receives cannot drift from the adapter's contract.
 */
export interface RuntimeModelStatusEvent {
  runtime: string;
  modelId: string;
  state: ModelStatus;
  /** Human-readable detail (e.g. the failure reason). */
  message?: string;
}

export type RuntimeModelStatusListener = (event: RuntimeModelStatusEvent) => void;

// Abstract base class with common functionality
export abstract class BaseRuntimeAdapter implements RuntimeAdapter {
  abstract readonly type: RuntimeType;
  protected _endpoint: string;
  protected _connected: boolean = false;
  protected _models: Model[] = [];
  private _statusListeners = new Set<RuntimeModelStatusListener>();

  constructor(endpoint: string) {
    this._endpoint = endpoint;
  }

  get endpoint(): string {
    return this._endpoint;
  }

  /**
   * Point this adapter at a different endpoint.
   *
   * Used by `services/runtimes/endpoints.ts`, so a runtime endpoint edited in Settings
   * takes effect on the next refresh instead of needing a server restart — before that
   * module existed the stored endpoints were read by nothing at all. A no-op when the URL
   * is unchanged, so the caller can apply the whole set every time.
   */
  setEndpoint(endpoint: string): void {
    this._endpoint = endpoint;
  }

  isConnected(): boolean {
    return this._connected;
  }

  /**
   * Subscribe to model lifecycle events (loading/loaded/unloaded/error).
   * Returns an unsubscribe function. Used by the WebSocket server to
   * broadcast `model_status` frames so clients can show load progress.
   */
  onModelStatus(listener: RuntimeModelStatusListener): () => void {
    this._statusListeners.add(listener);
    return () => {
      this._statusListeners.delete(listener);
    };
  }

  protected emitModelStatus(event: RuntimeModelStatusEvent): void {
    for (const listener of this._statusListeners) {
      try {
        listener(event);
      } catch {
        // A listener failing must never break model loading.
      }
    }
  }

  abstract connect(): Promise<boolean>;
  abstract disconnect(): Promise<void>;
  abstract getStatus(): Promise<RuntimeStatus>;
  abstract getModels(): Promise<Model[]>;
  abstract loadModel(modelId: string): Promise<boolean>;
  abstract unloadModel(modelId: string): Promise<boolean>;
  abstract getSupportedModalities(): Modality[];

  // Helper method for making HTTP requests
  protected async fetchJson<T>(path: string, options?: RequestInit): Promise<T> {
    const url = `${this._endpoint}${path}`;
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return response.json() as Promise<T>;
  }

  // Helper for streaming responses
  protected async *streamResponse(path: string, body: unknown): AsyncGenerator<string> {
    const url = `${this._endpoint}${path}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('No response body');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6);
          if (data === '[DONE]') return;
          try {
            const parsed = JSON.parse(data);
            if (parsed.message?.content) {
              yield parsed.message.content;
            }
          } catch {
            // Skip invalid JSON
          }
        }
      }
    }
  }
}
