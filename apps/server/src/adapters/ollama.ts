import type {
  Model,
  RuntimeStatus,
  Modality,
  TextModel,
  TextGenerationParams,
  ChatMessage,
  GenerationTokenUsage,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  BaseRuntimeAdapter,
  TextAdapter,
  type UsageListener,
  type ToolRoundMessage,
  type ToolRoundResult,
} from './base.js';
import { readLines } from './sse.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('ollama');

// Ollama API types
interface OllamaModel {
  name: string;
  modified_at: string;
  size: number;
  digest: string;
  details?: {
    format: string;
    family: string;
    parameter_size: string;
    quantization_level: string;
  };
}

interface OllamaGenerateRequest {
  model: string;
  prompt: string;
  stream?: boolean;
  options?: {
    temperature?: number;
    top_p?: number;
    top_k?: number;
    repeat_penalty?: number;
    num_predict?: number;
    seed?: number;
    stop?: string[];
  };
}

interface OllamaChatRequest {
  model: string;
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
  stream?: boolean;
  options?: OllamaGenerateRequest['options'];
}

/** Messages for /api/chat including tool call turns (Ollama native shape). */
export interface OllamaChatApiMessage {
  role: string;
  content?: string;
  tool_name?: string;
  tool_calls?: Array<{
    id?: string;
    type?: string;
    function: { name: string; arguments?: string };
  }>;
}

/**
 * The tool-round contract's message → Ollama's wire shape.
 *
 * Ollama names the fields differently from OpenAI (`tool_calls` on the assistant turn, `tool_name` on
 * the result), which is why the loop now speaks the neutral shape in `base.ts` and each adapter
 * translates here rather than leaking a provider's spelling into the loop.
 */
function toOllamaMessage(message: ToolRoundMessage): OllamaChatApiMessage {
  const out: OllamaChatApiMessage = { role: message.role };
  if (message.content !== undefined) out.content = message.content;
  if (message.name) out.tool_name = message.name;
  if (message.toolCalls?.length) {
    out.tool_calls = message.toolCalls.map((call) => ({
      ...defined('id', call.id),
      function: { name: call.name, arguments: call.arguments },
    }));
  }
  return out;
}

/** Ollama's answer → the neutral shape. Arguments keep Ollama's JSON string, which is what it returns. */
function fromOllamaMessage(message: OllamaChatApiMessage): ToolRoundMessage {
  const out: ToolRoundMessage = { role: (message.role as ToolRoundMessage['role']) ?? 'assistant' };
  if (message.content !== undefined) out.content = message.content;
  if (message.tool_name) out.name = message.tool_name;
  if (message.tool_calls?.length) {
    out.toolCalls = message.tool_calls.map((call) => ({
      ...defined('id', call.id),
      name: call.function.name,
      arguments: call.function.arguments ?? '{}',
    }));
  }
  return out;
}

interface OllamaResponse {
  model: string;
  created_at: string;
  message?: {
    role: string;
    content: string;
  };
  response?: string;
  done: boolean;
  total_duration?: number;
  eval_count?: number;
  prompt_eval_count?: number;
}

/**
 * `POST /api/embed`.
 *
 * Verified against Ollama's API reference: `input` takes a string or an array, and the
 * reply is `embeddings` — one vector per input, **in request order**. `truncate` is left
 * at its default (`true`) so a chunk longer than the model's window is cut rather than
 * failing the whole batch.
 */
interface OllamaEmbedResponse {
  model?: string;
  embeddings?: number[][];
  error?: string;
}

/** Ollama reports counts on the final object of both chat and generate. */
function usageFromOllama(data: OllamaResponse): GenerationTokenUsage | undefined {
  const prompt = data.prompt_eval_count;
  const completion = data.eval_count;
  if (prompt === undefined && completion === undefined) return undefined;
  // `total` is unconditional here: the guard above means at least one counter is
  // present, so a conditional spread would carry an unreachable false branch.
  return {
    ...(prompt !== undefined ? { prompt } : {}),
    ...(completion !== undefined ? { completion } : {}),
    total: (prompt ?? 0) + (completion ?? 0),
  };
}

export class OllamaAdapter extends BaseRuntimeAdapter implements TextAdapter {
  readonly type = 'ollama' as const;

  constructor(endpoint: string = 'http://localhost:11434') {
    super(endpoint);
  }

  getSupportedModalities(): Modality[] {
    return ['text'];
  }

  /**
   * Stream newline-delimited JSON, accumulating one text field.
   *
   * Ollama streams JSONL, not SSE: one object per line, `{"message":{"content":…}}`
   * for chat and `{"response":…}` for completion, ending with `{"done":true}`.
   * Framing comes from the shared line reader, which also fixes a bug in the loops
   * this replaced — they split each chunk on \n without keeping the partial line, so
   * an object straddling a chunk boundary was silently dropped.
   */
  private async consumeJsonLines(
    response: Response,
    pick: (data: OllamaResponse) => string | undefined,
    onToken: (token: string) => void,
    onDone?: (data: OllamaResponse) => void,
  ): Promise<string> {
    let fullContent = '';
    for await (const line of readLines(response)) {
      if (!line.trim()) continue;
      try {
        const data = JSON.parse(line) as OllamaResponse;
        if (data.done) onDone?.(data);
        const piece = pick(data);
        if (piece) {
          fullContent += piece;
          onToken(piece);
        }
      } catch {
        // Skip invalid JSON
      }
    }
    return fullContent;
  }

  async connect(): Promise<boolean> {
    try {
      const response = await fetch(`${this._endpoint}/api/tags`);
      if (response.ok) {
        this._connected = true;
        await this.getModels();
        return true;
      }
    } catch (error) {
      log.error({ err: error }, 'Failed to connect to Ollama:');
    }
    this._connected = false;
    return false;
  }

  async disconnect(): Promise<void> {
    this._connected = false;
    this._models = [];
  }

  async getStatus(): Promise<RuntimeStatus> {
    const models = await this.getModels();
    return {
      type: this.type,
      connected: this._connected,
      endpoint: this._endpoint,
      models,
    };
  }

  async getModels(): Promise<Model[]> {
    try {
      const response = await fetch(`${this._endpoint}/api/tags`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as { models: OllamaModel[] };

      this._models = data.models.map((model): TextModel => ({
        id: model.name,
        name: model.name,
        modality: 'text',
        status: 'loaded',
        runtime: 'ollama',
        supportsStreaming: true,
        metadata: {
          size: model.size,
          digest: model.digest,
          modifiedAt: model.modified_at,
          details: model.details,
        },
      }));

      return this._models;
    } catch (error) {
      log.error({ err: error }, 'Failed to fetch Ollama models:');
      return [];
    }
  }

  async loadModel(modelId: string): Promise<boolean> {
    try {
      // Ollama loads models on-demand, but we can pull if not present
      const response = await fetch(`${this._endpoint}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelId, stream: false }),
      });

      return response.ok;
    } catch (error) {
      log.error({ err: error }, 'Failed to load Ollama model:');
      return false;
    }
  }

  async unloadModel(modelId: string): Promise<boolean> {
    try {
      const response = await fetch(`${this._endpoint}/api/unload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelId }),
      });

      return response.ok;
    } catch (error) {
      log.error({ err: error }, 'Failed to unload Ollama model:');
      return false;
    }
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
    signal?: AbortSignal,
  ): Promise<string> {
    const request: OllamaChatRequest = {
      model: modelId,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream: !!onToken,
      options: {
        ...defined('temperature', params.temperature),
        ...defined('top_p', params.topP),
        ...defined('top_k', params.topK),
        ...defined('repeat_penalty', params.repeatPenalty),
        ...defined('num_predict', params.maxTokens),
        ...defined('seed', params.seed),
        ...defined('stop', params.stop),
      },
    };

    if (onToken) {
      // Streaming mode
      return await this.streamChat(request, onToken, onUsage, signal);
    } else {
      // Non-streaming mode
      const response = await fetch(`${this._endpoint}/api/chat`, this.postInit({ ...request, stream: false }, signal));

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as OllamaResponse;
      const usage = usageFromOllama(data);
      if (usage) onUsage?.(usage);
      return data.message?.content || '';
    }
  }

  /**
   * Embed texts through `POST /api/embed`.
   *
   * Ollama answers one vector per input in request order, so the result is indexed
   * positionally by the caller (the vector indexer). A model that is not an embedding
   * model fails here with Ollama's own message rather than returning something
   * unusable, and a reply whose length disagrees with the request is refused — a short
   * answer would attach embeddings to the wrong chunks.
   */
  async embedTexts(modelId: string, texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];

    const response = await fetch(
      `${this._endpoint}/api/embed`,
      this.postInit({ model: modelId, input: texts }, signal),
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = (await response.json()) as OllamaEmbedResponse;
    if (data.error) throw new Error(data.error);

    const embeddings = data.embeddings ?? [];
    if (embeddings.length !== texts.length) {
      throw new Error(
        `Ollama returned ${embeddings.length} embeddings for ${texts.length} inputs, so they cannot be matched to their text.`,
      );
    }
    return embeddings;
  }

  /**
   * A POST body, carrying the abort signal only when the caller supplied one.
   *
   * `ChatCapableAdapter.chat` has declared an optional `signal` since the chat
   * socket learned to abort on close, but nothing consumed it — so a Stop press
   * cancelled a `Promise` nobody was listening to while the runtime kept
   * generating. Threading it into `fetch` is what makes the abort real: an
   * aborted request rejects, which the agent-run recorder then records as
   * `cancelled` rather than leaving a run `running` for ever.
   */
  private postInit(body: unknown, signal?: AbortSignal): RequestInit {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
    if (signal) init.signal = signal;
    return init;
  }

  /**
   * Non-streaming `/api/chat` round — the tool-calling contract (`adapters/base.ts`).
   *
   * Pass `tools` for function calling; `messages` may carry an assistant turn's `toolCalls` and the
   * `tool` turns that answer them. The wire spelling (`tool_calls` / `tool_name`) stays in this
   * adapter: the loop reads `ToolRoundMessage`, so a second runtime can implement the same contract
   * without the loop knowing either protocol.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    _onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    const body: Record<string, unknown> = {
      model: modelId,
      messages: messages.map(toOllamaMessage),
      stream: false,
      options: {
        temperature: params.temperature,
        top_p: params.topP,
        top_k: params.topK,
        repeat_penalty: params.repeatPenalty,
        num_predict: params.maxTokens,
        seed: params.seed,
        stop: params.stop,
      },
    };
    if (tools && tools.length > 0) {
      body.tools = tools;
    }

    const response = await fetch(`${this._endpoint}/api/chat`, this.postInit(body, signal));

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Ollama chat ${response.status}: ${errText.slice(0, 400)}`);
    }

    const data = (await response.json()) as OllamaResponse & { message?: OllamaChatApiMessage };
    if (!data.message) {
      throw new Error('Ollama returned no message');
    }
    const usage = usageFromOllama(data);
    return { message: fromOllamaMessage(data.message), ...(usage ? { usage } : {}) };
  }

  private async streamChat(
    request: OllamaChatRequest,
    onToken: (token: string) => void,
    onUsage?: UsageListener,
    signal?: AbortSignal,
  ): Promise<string> {
    const response = await fetch(`${this._endpoint}/api/chat`, this.postInit(request, signal));

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return this.consumeJsonLines(
      response,
      (data) => data.message?.content,
      onToken,
      (data) => {
        const usage = usageFromOllama(data);
        if (usage) onUsage?.(usage);
      },
    );
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    const request: OllamaGenerateRequest = {
      model: modelId,
      prompt,
      stream: !!onToken,
      options: {
        ...defined('temperature', params.temperature),
        ...defined('top_p', params.topP),
        ...defined('top_k', params.topK),
        ...defined('repeat_penalty', params.repeatPenalty),
        ...defined('num_predict', params.maxTokens),
        ...defined('seed', params.seed),
        ...defined('stop', params.stop),
      },
    };

    if (onToken) {
      return await this.streamGenerate(request, onToken, onUsage);
    } else {
      const response = await fetch(`${this._endpoint}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, stream: false }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = (await response.json()) as OllamaResponse;
      const usage = usageFromOllama(data);
      if (usage) onUsage?.(usage);
      return data.response || '';
    }
  }

  private async streamGenerate(
    request: OllamaGenerateRequest,
    onToken: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    const response = await fetch(`${this._endpoint}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return this.consumeJsonLines(
      response,
      (data) => data.response,
      onToken,
      (data) => {
        const usage = usageFromOllama(data);
        if (usage) onUsage?.(usage);
      },
    );
  }
}
