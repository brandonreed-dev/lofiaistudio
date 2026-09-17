import type { CloudProvider, Modality, TextGenerationParams, ImageGenerationParams, ChatMessage, CloudCatalogModel } from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';

/**
 * OpenAI catalog entries that are never chat models (embeddings, audio,
 * images, moderation, legacy completions). Keeps the chat model list focused.
 */
const NON_CHAT_MODEL_HINTS = [
  'embedding',
  'whisper',
  'tts',
  'dall-e',
  'moderation',
  'davinci',
  'babbage',
  'audio',
  'realtime',
  'image',
  'search',
];

export class OpenAIAdapter implements CloudAdapter {
  readonly provider: CloudProvider = 'openai';
  readonly name = 'OpenAI';
  readonly supportedModalities: Modality[] = ['text', 'image', 'audio'];
  private apiKey: string;
  private baseUrl = 'https://api.openai.com/v1';

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    if (baseUrl) this.baseUrl = baseUrl;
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

  /**
   * OpenAI-compatible catalog. The API exposes weights/assistants alongside
   * chat models, so only ids that look like chat completions models are kept.
   */
  async listModels(): Promise<CloudCatalogModel[]> {
    const response = await fetch(`${this.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!response.ok) {
      throw new Error(`OpenAI API error (${response.status})`);
    }
    const data = (await response.json()) as { data?: Array<{ id?: string }> };
    return (data.data ?? [])
      .map((entry) => entry.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
      .filter((id) => !NON_CHAT_MODEL_HINTS.some((hint) => id.includes(hint)))
      .sort((a, b) => a.localeCompare(b))
      .map((id) => ({ id, name: id, provider: this.provider, modality: 'text' as const }));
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
      temperature: params.temperature ?? 0.7,
      top_p: params.topP ?? 0.9,
      max_tokens: params.maxTokens ?? 2048,
      stop: params.stop,
      stream: onToken ? true : false,
    };

    if (params.seed !== undefined) body.seed = params.seed;

    if (onToken) {
      return this.streamChat(body, onToken);
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error (${response.status}): ${error}`);
    }

    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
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

  async textToImage(
    modelId: string,
    prompt: string,
    negativePrompt: string | null,
    params: ImageGenerationParams
  ): Promise<{ images: string[]; seeds: number[] }> {
    const body: Record<string, unknown> = {
      model: modelId || 'dall-e-3',
      prompt,
      n: params.batchSize ?? 1,
      size: `${params.width ?? 1024}x${params.height ?? 1024}`,
    };

    if (negativePrompt) body.negative_prompt = negativePrompt;

    const response = await fetch(`${this.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI Image API error (${response.status}): ${error}`);
    }

    const data = await response.json() as { data?: Array<{ url?: string; b64_json?: string }> };
    const images: string[] = data.data?.map((item) => item.url ?? item.b64_json ?? '') ?? [];
    return { images, seeds: [] };
  }

  private async streamChat(
    body: Record<string, unknown>,
    onToken: (token: string) => void
  ): Promise<string> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error (${response.status}): ${error}`);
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
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') return fullContent;
          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content ?? '';
            if (content) {
              fullContent += content;
              onToken(content);
            }
          } catch {
            // Skip invalid JSON
          }
        }
      }
    }

    return fullContent;
  }
}