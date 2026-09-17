import type { CloudProvider, Modality, TextGenerationParams, ChatMessage, CloudCatalogModel } from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';

/**
 * OpenRouter cloud adapter. OpenRouter is an inference aggregator with an
 * OpenAI-compatible API — it is a *runtime* fallback, never a download source.
 */
export class OpenRouterAdapter implements CloudAdapter {
  readonly provider: CloudProvider = 'openrouter';
  readonly name = 'OpenRouter';
  readonly supportedModalities: Modality[] = ['text'];
  private apiKey: string;
  private baseUrl = 'https://openrouter.ai/api/v1';

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    if (baseUrl) this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  async validateConnection(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
      // OpenRouter recommends attribution headers.
      'HTTP-Referer': 'https://lofiaistudio.com',
      'X-Title': 'LoFi AI Studio',
    };
  }

  /** OpenRouter's catalog includes display names and context lengths. */
  async listModels(): Promise<CloudCatalogModel[]> {
    const response = await fetch(`${this.baseUrl}/models`, { headers: this.headers() });
    if (!response.ok) {
      throw new Error(`OpenRouter API error (${response.status})`);
    }
    const data = (await response.json()) as {
      data?: Array<{ id?: string; name?: string; context_length?: number }>;
    };
    return (data.data ?? [])
      .filter((entry): entry is { id: string; name?: string; context_length?: number } =>
        typeof entry.id === 'string' && entry.id.length > 0
      )
      .map((entry) => ({
        id: entry.id,
        name: entry.name ?? entry.id,
        provider: this.provider,
        modality: 'text' as const,
        contextLength: entry.context_length,
      }));
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void
  ): Promise<string> {
    const body: Record<string, unknown> = {
      model: modelId,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream: onToken ? true : false,
    };
    if (params.temperature !== undefined) body.temperature = params.temperature;
    if (params.topP !== undefined) body.top_p = params.topP;
    if (params.maxTokens !== undefined) body.max_tokens = params.maxTokens;
    if (params.stop) body.stop = params.stop;
    if (params.seed !== undefined) body.seed = params.seed;

    if (onToken) {
      return this.streamChat(body, onToken);
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenRouter API error (${response.status}): ${error}`);
    }
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? '';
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

  private async streamChat(
    body: Record<string, unknown>,
    onToken: (token: string) => void
  ): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenRouter API error (${response.status}): ${error}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6).trim();
        if (data === '[DONE]') return fullContent;
        try {
          const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
          const content = parsed.choices?.[0]?.delta?.content ?? '';
          if (content) {
            fullContent += content;
            onToken(content);
          }
        } catch {
          // Skip malformed events.
        }
      }
    }
    return fullContent;
  }
}