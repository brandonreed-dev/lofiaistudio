import type {
  ChatImageAttachment,
  ChatMessage,
  Modality,
  Model,
  RuntimeStatus,
  TextGenerationParams,
  TextModel,
} from '@lofiaistudio/shared';
import {
  BaseRuntimeAdapter,
  type TextAdapter,
  type ToolRoundMessage,
  type ToolRoundResult,
  type UsageListener,
} from './base.js';
import {
  fetchOpenAiModels,
  openAiChat,
  openAiChatBody,
  openAiToolBody,
  openAiToolRound,
  type OpenAiTarget,
} from './openaiChat.js';
import { embedViaOpenAi } from './openaiEmbed.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('openai-compatible');

/**
 * Any local server that speaks the OpenAI HTTP surface.
 *
 * LM Studio, `llama.cpp --server`, vLLM and Ollama's own `/v1` compatibility layer are one
 * protocol with different names, and Studio has no dedicated adapter for the first three.
 * One adapter with a configurable endpoint covers them — which is what makes the Servers
 * panel's "Add server" a real feature rather than a form that writes nothing.
 *
 * Four deliberate properties:
 *
 * 1. **No default endpoint.** `''` means "not configured", and the adapter then refuses to
 *    connect instead of probing an address nobody named. `GET /api/runtimes` reports it as
 *    offline with an empty endpoint, and the panel renders that as *Not configured*.
 * 2. **One at a time.** The registry is keyed by runtime type, so pointing this at a second
 *    server replaces the first. Multi-instance support needs a type→instance model, which
 *    is a bigger change than a settings field.
 * 3. **No API key.** A local server that requires one is not supported yet; the panel says
 *    so rather than offering a field that goes nowhere.
 * 4. **Models are listed, never "loaded".** The server loads on demand and does not report
 *    residency, so a model's status is `unloaded` — "not reported as loaded" — and
 *    `loadSemantics` classifies this runtime as *bookkeeping*, so the Models panel offers no
 *    load control for it (`docs/models.md`).
 */
export class OpenAICompatibleAdapter extends BaseRuntimeAdapter implements TextAdapter {
  readonly type = 'openai-compatible' as const;

  constructor(endpoint: string = '') {
    // A trailing slash would double up against every path in `openaiChat`.
    super(endpoint.trim().replace(/\/+$/, ''));
  }

  /** True once an endpoint has been stored — the gate on every network call here. */
  get configured(): boolean {
    return this._endpoint !== '';
  }

  private target(): OpenAiTarget {
    return {
      baseUrl: this._endpoint,
      label: 'OpenAI-compatible server',
      // No credentials: this adapter has no key field, and inventing a bearer token for a
      // local server would be a claim about its configuration we cannot check.
      headers: (json = true) => (json ? { 'Content-Type': 'application/json' } : {}),
    };
  }

  /**
   * Embed texts through `POST /v1/embeddings`.
   *
   * The same endpoint the cloud providers use, through the shared `openaiEmbed` helper —
   * so LM Studio, `llama.cpp --server` and vLLM all gain the vector index's embedding
   * capability without a second implementation of the wire protocol. Refuses while no
   * endpoint is stored, like every other network call in this adapter.
   */
  async embedTexts(modelId: string, texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (!this.configured) {
      throw new Error('This OpenAI-compatible runtime has no endpoint configured.');
    }
    return embedViaOpenAi({
      endpoint: this._endpoint,
      modelId,
      texts,
      headers: { 'Content-Type': 'application/json' },
      ...(signal ? { signal } : {}),
    });
  }

  getSupportedModalities(): Modality[] {
    return ['text'];
  }

  async connect(): Promise<boolean> {
    if (!this.configured) {
      this._connected = false;
      return false;
    }
    try {
      await this.getModels();
      this._connected = true;
      return true;
    } catch (error) {
      this._connected = false;
      log.warn(`Could not reach ${this._endpoint}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async disconnect(): Promise<void> {
    this._connected = false;
  }

  async getStatus(): Promise<RuntimeStatus> {
    if (!this.configured) {
      // "Not configured" rather than "offline": there is no address to be offline *at*.
      return { type: this.type, connected: false, endpoint: '', models: [] };
    }
    try {
      const models = await this.getModels();
      this._connected = true;
      return { type: this.type, connected: true, endpoint: this._endpoint, models };
    } catch {
      this._connected = false;
      return { type: this.type, connected: false, endpoint: this._endpoint, models: [] };
    }
  }

  async getModels(): Promise<Model[]> {
    if (!this.configured) return [];
    const entries = await fetchOpenAiModels(this.target());
    this._models = entries.map((entry): TextModel => ({
      id: entry.id,
      name: entry.name ?? entry.id,
      modality: 'text',
      // Not reported as loaded — see the class comment. Never `loaded`: the server has
      // told us the model is *available*, which is a different claim.
      status: 'unloaded',
      runtime: this.type,
      ...(entry.contextLength !== undefined ? { contextLength: entry.contextLength } : {}),
    }));
    return this._models;
  }

  /**
   * Nothing to load.
   *
   * The server owns its own models, so there is no load to perform and no state to flip.
   * `false` rather than `true`: the Models panel's `loadSemantics` gives this runtime no
   * load control, so this is never called — and if it ever were, "it did not happen" is the
   * honest answer.
   */
  async loadModel(_modelId: string): Promise<boolean> {
    return false;
  }

  /** Nothing to unload, for the same reason. */
  async unloadModel(_modelId: string): Promise<boolean> {
    return false;
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    if (!this.configured) {
      throw new Error('No OpenAI-compatible server is configured. Set its endpoint in Servers → Configure.');
    }
    const body = openAiChatBody(modelId, messages, params, Boolean(onToken));
    return openAiChat(this.target(), body, onToken, onUsage);
  }

  /**
   * The same surface with image attachments — the shape a vision-capable server (`llama.cpp
   * --server` with `--mmproj`) expects in `chat/completions`.
   */
  async chatWithImages(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    images: ChatImageAttachment[],
    onToken?: (token: string) => void,
    onUsage?: UsageListener,
  ): Promise<string> {
    if (!this.configured) {
      throw new Error('No OpenAI-compatible server is configured. Set its endpoint in Servers → Configure.');
    }
    const body = openAiChatBody(modelId, messages, params, Boolean(onToken), images);
    return openAiChat(this.target(), body, onToken, onUsage);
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

  /**
   * One tool round, on the very same `/chat/completions` surface as `chat`.
   *
   * This is the line that makes "an agent on LM Studio, `llama.cpp --server` or vLLM runs its skills"
   * true rather than aspirational: the loop depends on `ToolCapableAdapter`, and the capability is the
   * method. Nothing above had to change — the neutral message shape is translated by `openAiToolMessages`.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    _onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    if (!this.configured) {
      throw new Error('No OpenAI-compatible server is configured. Set its endpoint in Servers → Configure.');
    }
    return openAiToolRound(this.target(), openAiToolBody(modelId, messages, params, tools), signal);
  }
}
