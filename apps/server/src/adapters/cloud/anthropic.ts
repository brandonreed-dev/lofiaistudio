import type {
  CloudProvider,
  ChatImageAttachment,
  GenerationTokenUsage,
  Modality,
  TextGenerationParams,
  ChatMessage,
  CloudCatalogModel,
} from '@lofiaistudio/shared';
import type { CloudAdapter } from './index.js';
import type { ToolRoundMessage, ToolRoundResult } from '../base.js';

/** Anthropic's content blocks, as this adapter reads and writes them. */
type AnthropicBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string };

/** Convert the neutral tool table into Anthropic's `tools` shape. */
function toAnthropicTools(tools: unknown[] | undefined): unknown[] {
  if (!tools?.length) return [];
  return tools.flatMap((tool) => {
    const fn = (tool as { function?: { name?: unknown; description?: unknown; parameters?: unknown } }).function;
    if (typeof fn?.name !== 'string' || !fn.name) return [];
    return [
      {
        name: fn.name,
        description: typeof fn.description === 'string' ? fn.description : '',
        input_schema:
          fn.parameters && typeof fn.parameters === 'object' ? fn.parameters : { type: 'object', properties: {} },
      },
    ];
  });
}

/** Parse a neutral `arguments` string; an unparseable one becomes an empty input. */
function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Translate the neutral tool conversation into Anthropic messages.
 *
 * Anthropic carries a tool result as a **user** message with a `tool_result` block, not a `tool`
 * role, and it requires alternating turns. Consecutive tool results are therefore merged into one
 * user message; otherwise a two-call round would produce two adjacent user turns and the API would
 * reject it.
 */
function toAnthropicMessages(
  messages: ToolRoundMessage[],
): Array<{ role: 'user' | 'assistant'; content: string | AnthropicBlock[] }> {
  const out: Array<{ role: 'user' | 'assistant'; content: string | AnthropicBlock[] }> = [];

  for (const message of messages) {
    if (message.role === 'system') continue;

    if (message.role === 'tool') {
      const block: AnthropicBlock = {
        type: 'tool_result',
        tool_use_id: message.toolCallId ?? message.name ?? 'unknown',
        content: message.content ?? '',
      };
      const last = out[out.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content)) {
        last.content.push(block);
      } else {
        out.push({ role: 'user', content: [block] });
      }
      continue;
    }

    if (message.role === 'assistant') {
      const blocks: AnthropicBlock[] = [];
      if (message.content) blocks.push({ type: 'text', text: message.content });
      for (const call of message.toolCalls ?? []) {
        blocks.push({
          type: 'tool_use',
          id: call.id ?? call.name,
          name: call.name,
          input: parseToolArguments(call.arguments),
        });
      }
      out.push({ role: 'assistant', content: blocks.length > 0 ? blocks : '' });
      continue;
    }

    out.push({ role: 'user', content: message.content ?? '' });
  }

  return out;
}

export class AnthropicAdapter implements CloudAdapter {
  readonly provider: CloudProvider = 'anthropic';
  readonly name = 'Anthropic';
  readonly supportedModalities: Modality[] = ['text'];
  private apiKey: string;
  private baseUrl = 'https://api.anthropic.com/v1';
  private apiVersion = '2023-06-01';

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    if (baseUrl) this.baseUrl = baseUrl;
  }

  async validateConnection(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': this.apiVersion,
        },
        body: JSON.stringify({
          model: 'claude-3-haiku-20240307',
          max_tokens: 10,
          messages: [{ role: 'user', content: 'ping' }],
        }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Anthropic's `/models` endpoint requires the `x-api-key` + version headers. */
  async listModels(): Promise<CloudCatalogModel[]> {
    const response = await fetch(`${this.baseUrl}/models?limit=100`, {
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': this.apiVersion,
      },
    });
    if (!response.ok) {
      throw new Error(`Anthropic API error (${response.status})`);
    }
    const data = (await response.json()) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };
    return (data.data ?? [])
      .filter(
        (entry): entry is { id: string; display_name?: string } => typeof entry.id === 'string' && entry.id.length > 0,
      )
      .map((entry) => ({
        id: entry.id,
        name: entry.display_name ?? entry.id,
        provider: this.provider,
        modality: 'text' as const,
      }));
  }

  async chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string> {
    // Extract system prompt if present
    const systemMessages = messages.filter((m) => m.role === 'system');
    const systemPrompt = systemMessages.map((m) => m.content).join('\n');
    const nonSystemMessages = messages.filter((m) => m.role !== 'system');

    const body: Record<string, unknown> = {
      model: modelId,
      max_tokens: params.maxTokens ?? 2048,
      messages: nonSystemMessages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      temperature: params.temperature ?? 0.7,
      top_p: params.topP ?? 0.9,
      top_k: params.topK ?? 40,
      stop_sequences: params.stop,
      stream: onToken ? true : false,
    };

    if (systemPrompt) {
      body.system = systemPrompt;
    }

    if (onToken) {
      return this.streamChat(body, onToken, onUsage);
    }

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': this.apiVersion,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const input = data.usage?.input_tokens;
    const output = data.usage?.output_tokens;
    if (input !== undefined || output !== undefined) {
      onUsage?.({
        ...(input !== undefined ? { prompt: input } : {}),
        ...(output !== undefined ? { completion: output } : {}),
        total: (input ?? 0) + (output ?? 0),
      });
    }
    return data.content?.[0]?.text ?? '';
  }

  /**
   * One tool-calling round.
   *
   * The loop speaks `ToolRoundMessage`; this method is the only place that knows Anthropic's
   * `tool_use` / `tool_result` blocks and its alternating-turn rule.
   */
  async chatCompleteRound(
    modelId: string,
    messages: ToolRoundMessage[],
    params: TextGenerationParams,
    tools?: unknown[],
    signal?: AbortSignal,
    _onToken?: (token: string) => void,
  ): Promise<ToolRoundResult> {
    const systemPrompt = messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content ?? '')
      .join('\n');

    const body: Record<string, unknown> = {
      model: modelId,
      max_tokens: params.maxTokens ?? 2048,
      messages: toAnthropicMessages(messages),
      temperature: params.temperature ?? 0.7,
      top_p: params.topP ?? 0.9,
      top_k: params.topK ?? 40,
      stop_sequences: params.stop,
      stream: false,
    };
    if (systemPrompt) body.system = systemPrompt;
    const anthropicTools = toAnthropicTools(tools);
    if (anthropicTools.length > 0) body.tools = anthropicTools;

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': this.apiVersion,
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as {
      content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const blocks = data.content ?? [];
    const content = blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    const toolCalls = blocks
      .filter((block) => block.type === 'tool_use' && typeof block.name === 'string')
      .map((block) => ({
        ...(block.id ? { id: block.id } : {}),
        name: block.name as string,
        arguments: JSON.stringify(block.input ?? {}),
      }));

    const input = data.usage?.input_tokens;
    const output = data.usage?.output_tokens;
    const usage =
      input !== undefined || output !== undefined
        ? {
            ...(input !== undefined ? { prompt: input } : {}),
            ...(output !== undefined ? { completion: output } : {}),
            total: (input ?? 0) + (output ?? 0),
          }
        : undefined;

    return {
      message: {
        role: 'assistant',
        content,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      },
      ...(usage ? { usage } : {}),
    };
  }

  /**
   * The same chat with image attachments, as Anthropic `image` content blocks.
   *
   * Vision is answered in a single non-streaming round: the adapter still forwards the reply once
   * through `onToken` so the caller's contract is unchanged.
   */
  async chatWithImages(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    images: ChatImageAttachment[],
    onToken?: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string> {
    const systemMessages = messages.filter((m) => m.role === 'system');
    const systemPrompt = systemMessages.map((m) => m.content).join('\n');
    const nonSystem = messages.filter((m) => m.role !== 'system');

    const imageBlocks = images.map((image) => {
      const match = /^data:(image\/[^;]+);base64,(.*)$/s.exec(image.dataUrl);
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: match?.[1] ?? 'image/png',
          data: match?.[2] ?? image.dataUrl.replace(/^data:[^,]+,/, ''),
        },
      };
    });

    const mapped = nonSystem.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content as unknown,
    }));
    const last = mapped[mapped.length - 1];
    if (last && last.role === 'user') {
      last.content = [{ type: 'text', text: String(last.content) }, ...imageBlocks];
    }

    const body: Record<string, unknown> = {
      model: modelId,
      max_tokens: params.maxTokens ?? 2048,
      messages: mapped,
      temperature: params.temperature ?? 0.7,
      top_p: params.topP ?? 0.9,
      top_k: params.topK ?? 40,
      stop_sequences: params.stop,
      stream: false,
    };
    if (systemPrompt) body.system = systemPrompt;

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': this.apiVersion,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error (${response.status}): ${error}`);
    }

    const data = (await response.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = data.content?.[0]?.text ?? '';
    if (onToken && text) onToken(text);
    const input = data.usage?.input_tokens;
    const output = data.usage?.output_tokens;
    if (input !== undefined || output !== undefined) {
      onUsage?.({
        ...(input !== undefined ? { prompt: input } : {}),
        ...(output !== undefined ? { completion: output } : {}),
        total: (input ?? 0) + (output ?? 0),
      });
    }
    return text;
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

  private async streamChat(
    body: Record<string, unknown>,
    onToken: (token: string) => void,
    onUsage?: (usage: GenerationTokenUsage) => void,
  ): Promise<string> {
    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': this.apiVersion,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Anthropic API error (${response.status}): ${error}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    const reportUsage = () => {
      if (inputTokens === undefined && outputTokens === undefined) return;
      onUsage?.({
        ...(inputTokens !== undefined ? { prompt: inputTokens } : {}),
        ...(outputTokens !== undefined ? { completion: outputTokens } : {}),
        total: (inputTokens ?? 0) + (outputTokens ?? 0),
      });
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') {
            reportUsage();
            return fullContent;
          }
          try {
            const parsed = JSON.parse(data);
            if (parsed.type === 'message_start' && parsed.message?.usage?.input_tokens !== undefined) {
              inputTokens = parsed.message.usage.input_tokens;
            }
            if (parsed.usage?.output_tokens !== undefined) {
              outputTokens = parsed.usage.output_tokens;
            }
            const content = parsed.delta?.text ?? parsed.content_block?.text ?? '';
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

    reportUsage();
    return fullContent;
  }
}
