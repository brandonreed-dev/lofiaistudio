import type {
  ChatMessage,
  CloudCatalogModel,
  CloudProvider,
  GenerationTokenUsage,
  Modality,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';
import type { ToolRoundMessage, ToolRoundResult } from '../base.js';
import {
  fetchOpenAiModels,
  openAiChat,
  openAiChatBody,
  openAiToolBody,
  openAiToolRound,
  type OpenAiTarget,
} from '../openaiChat.js';

/**
 * Shared implementation for OpenAI-compatible chat providers.
 *
 * `openai`, `deepseek` and `openrouter` are one API with three names, base URLs and
 * catalogs: `/models`, `/chat/completions`, `choices[0].message.content` for a reply,
 * `choices[0].delta.content` while streaming. Each carried its own copy of all of it,
 * and the copies had drifted — one trimmed SSE payloads before parsing, another did
 * not; one treated `[DONE]` as a return, another as a break.
 *
 * The wire protocol itself now lives in `../openaiChat.js`, because the local
 * `openai-compatible` runtime adapter speaks exactly the same protocol and a fourth copy of
 * the streaming loop was the alternative. This class keeps the parts that are genuinely
 * per-provider: identity, the catalog filter (OpenAI's list is full of embeddings and audio
 * models), extra request headers (OpenRouter's attribution), and extra modalities.
 */
export abstract class OpenAICompatibleAdapter implements CloudAdapter {
  abstract readonly provider: CloudProvider;
  abstract readonly name: string;
  readonly supportedModalities: Modality[] = ['text'];

  protected readonly apiKey: string;
  protected readonly baseUrl: string;

  constructor(apiKey: string, baseUrl: string) {
    this.apiKey = apiKey;
    // A trailing slash would double up against every path below.
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  /** Label used in error messages, e.g. `OpenAI API error (401)`. */
  protected get label(): string {
    return this.name;
  }

  /** Request headers. `json` is off for GETs, which have no body to describe. */
  protected headers(json = true): Record<string, string> {
    return {
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${this.apiKey}`,
    };
  }

  /** The shared transport, pointed at this provider with this provider's headers. */
  protected target(): OpenAiTarget {
    return {
      baseUrl: this.baseUrl,
      label: this.label,
      headers: (json = true) => this.headers(json),
    };
  }

  async validateConnection(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/models`, { headers: this.headers(false) });
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Whether a catalog id is a chat model worth offering. */
  protected catalogFilter(id: string): boolean {
    return id.length > 0;
  }

  /** Display name for a catalog entry; providers that report one override this. */
  protected catalogName(entry: { id: string; name?: string }): string {
    return entry.name ?? entry.id;
  }

  async listModels(): Promise<CloudCatalogModel[]> {
    const entries = await fetchOpenAiModels(this.target());

    return entries
      .filter((entry) => this.catalogFilter(entry.id))
      .map((entry) => ({
        id: entry.id,
        name: this.catalogName(entry),
        provider: this.provider,
        modality: 'text' as const,
        ...(entry.contextLength !== undefined ? { contextLength: entry.contextLength } : {}),
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Request body for `/chat/completions`; override to add provider-specific knobs. */
  protected chatBody(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    stream: boolean,
  ): Record<string, unknown> {
    return openAiChatBody(modelId, messages, params, stream);
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string> {
    // The body is built here rather than inside the transport, so a subclass that overrides
    // `chatBody` keeps its say in the payload.
    const body = this.chatBody(modelId, messages, params, Boolean(onToken));
    return openAiChat(this.target(), body, onToken, onUsage);
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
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
   * One tool round, on the same `/chat/completions` surface as `chat`.
   *
   * On the base class rather than on each provider, for the reason the chat loop is on the base class:
   * `openai`, `deepseek`, `openrouter`, `cline`, `opencode` and `together` are one protocol, and a tool
   * round is the same request with `tools` in it. A provider that genuinely differs (Anthropic) does not
   * extend this class, so it is not tool-capable — which `asToolCapable` reports as "no", not as an empty
   * trace.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    _onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    return openAiToolRound(this.target(), openAiToolBody(modelId, messages, params, tools), signal);
  }
}
