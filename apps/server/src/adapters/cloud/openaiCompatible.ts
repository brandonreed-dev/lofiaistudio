import type {
  ChatMessage,
  CloudCatalogModel,
  CloudProvider,
  GenerationTokenUsage,
  Modality,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';
import { readSseData, SSE_DONE } from '../sse.js';

interface OpenAiUsagePayload {
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/** Map an OpenAI-compatible `usage` block, or `undefined` when absent. */
function usageFromOpenAi(data: OpenAiUsagePayload): GenerationTokenUsage | undefined {
  const usage = data.usage;
  if (!usage) return undefined;
  const prompt = usage.prompt_tokens;
  const completion = usage.completion_tokens;
  if (prompt === undefined && completion === undefined && usage.total_tokens === undefined) {
    return undefined;
  }
  return {
    ...(prompt !== undefined ? { prompt } : {}),
    ...(completion !== undefined ? { completion } : {}),
    total: usage.total_tokens ?? (prompt ?? 0) + (completion ?? 0),
  };
}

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
      .filter((entry): entry is { id: string; name?: string; context_length?: number } => typeof entry.id === 'string')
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
    if (stream) {
      // Ask for the final usage frame. A gateway that does not support it simply
      // omits `usage`, which the Dashboard renders as "not reported".
      body.stream_options = { include_usage: true };
    }
    return body;
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string> {
    const body = this.chatBody(modelId, messages, params, Boolean(onToken));
    if (onToken) return this.streamChat(body, onToken, onUsage);

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`${this.label} API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as OpenAiUsagePayload & {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const usage = usageFromOpenAi(data);
    if (usage) onUsage?.(usage);
    return data.choices?.[0]?.message?.content ?? '';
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

  /** Stream a chat completion, accumulating the reply as it arrives. */
  protected async streamChat(
    body: Record<string, unknown>,
    onToken: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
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
    let usage: GenerationTokenUsage | undefined;
    for await (const payload of readSseData(response)) {
      if (payload === SSE_DONE) break;
      try {
        const parsed = JSON.parse(payload) as OpenAiUsagePayload & {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const reported = usageFromOpenAi(parsed);
        if (reported) usage = reported;
        const content = parsed.choices?.[0]?.delta?.content ?? '';
        if (content) {
          fullContent += content;
          onToken(content);
        }
      } catch {
        // Providers interleave keep-alive and comment events; skip what is not JSON.
      }
    }

    if (usage) onUsage?.(usage);
    return fullContent;
  }
}
