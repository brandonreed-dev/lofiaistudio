import type {
  ChatMessage,
  CloudCatalogModel,
  CloudProvider,
  Modality,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';
import { readSseData, SSE_DONE } from '../sse.js';

/**
 * Shared implementation for OpenAI-compatible chat providers.
 *
 * `openai`, `deepseek` and `openrouter` are one API with three names, base URLs and
 * catalogs: `/models`, `/chat/completions`, `choices[0].message.content` for a reply,
 * `choices[0].delta.content` while streaming. Each carried its own copy of all of it,
 * and the copies had drifted — one trimmed SSE payloads before parsing, another did
 * not; one treated `[DONE]` as a return, another as a break.
 *
 * Subclasses supply the identity and override only what genuinely differs: the catalog
 * filter (OpenAI's list is full of embeddings and audio models), extra request headers
 * (OpenRouter's attribution), or extra modalities (OpenAI's images and audio).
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
    const response = await fetch(`${this.baseUrl}/models`, { headers: this.headers(false) });
    if (!response.ok) {
      throw new Error(`${this.label} API error (${response.status})`);
    }

    const data = (await response.json()) as {
      data?: Array<{ id?: string; name?: string; context_length?: number }>;
    };

    return (data.data ?? [])
      .filter((entry): entry is { id: string; name?: string; context_length?: number } =>
        typeof entry.id === 'string',
      )
      .filter((entry) => this.catalogFilter(entry.id))
      .map((entry) => ({
        id: entry.id,
        name: this.catalogName(entry),
        provider: this.provider,
        modality: 'text' as const,
        ...(entry.context_length !== undefined ? { contextLength: entry.context_length } : {}),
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
    const body: Record<string, unknown> = {
      model: modelId,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: params.temperature ?? 0.7,
      top_p: params.topP ?? 0.9,
      max_tokens: params.maxTokens ?? 2048,
      stop: params.stop,
      stream,
    };
    if (params.seed !== undefined) body.seed = params.seed;
    return body;
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
  ): Promise<string> {
    const body = this.chatBody(modelId, messages, params, Boolean(onToken));
    if (onToken) return this.streamChat(body, onToken);

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`${this.label} API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? '';
  }

  async complete(
    modelId: string,
    prompt: string,
    params: TextGenerationParams,
    onToken?: (token: string) => void,
  ): Promise<string> {
    return this.chat(
      modelId,
      [{ id: 'user', role: 'user', content: prompt, timestamp: new Date() }],
      params,
      onToken,
    );
  }

  /** Stream a chat completion, accumulating the reply as it arrives. */
  protected async streamChat(
    body: Record<string, unknown>,
    onToken: (token: string) => void,
  ): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`${this.label} API error (${response.status}): ${error}`);
    }

    let fullContent = '';
    for await (const payload of readSseData(response)) {
      if (payload === SSE_DONE) break;
      try {
        const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> };
        const content = parsed.choices?.[0]?.delta?.content ?? '';
        if (content) {
          fullContent += content;
          onToken(content);
        }
      } catch {
        // Providers interleave keep-alive and comment events; skip what is not JSON.
      }
    }

    return fullContent;
  }
}
