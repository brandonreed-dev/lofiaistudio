import type { ChatMessage, GenerationTokenUsage, TextGenerationParams } from '@lofiaistudio/shared';
import { readSseData, SSE_DONE } from './sse.js';

/**
 * The OpenAI HTTP surface, shared by the cloud providers and the local
 * `openai-compatible` runtime adapter.
 *
 * `openai`, `deepseek`, `openrouter`, and — on the local side — LM Studio,
 * `llama.cpp --server` and vLLM are one protocol with different base URLs: `/models`,
 * `/chat/completions`, `choices[0].message.content` for a reply, `choices[0].delta.content`
 * while streaming. This module is that protocol, once, so the local adapter added for the
 * Servers panel's "Add server" did not become a fourth copy of the streaming loop.
 *
 * The caller owns the **request body**, because that is where providers genuinely differ
 * (OpenRouter adds attribution headers, and a future provider may reshape the payload).
 */

/** Where to send the request, and how to label it in an error. */
export interface OpenAiTarget {
  /** Base URL with no trailing slash. */
  baseUrl: string;
  /** Used in error messages, e.g. `LM Studio API error (401)`. */
  label: string;
  /** Request headers. `json` is false for GETs, which have no body to describe. */
  headers: (json?: boolean) => Record<string, string>;
}

interface OpenAiUsagePayload {
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

/** Map an OpenAI-compatible `usage` block, or `undefined` when absent. */
export function usageFromOpenAi(data: OpenAiUsagePayload): GenerationTokenUsage | undefined {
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

/** Request body for `/chat/completions`. */
export function openAiChatBody(
  modelId: string,
  messages: ChatMessage[],
  params: TextGenerationParams,
  stream: boolean,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages: messages.map((message) => ({ role: message.role, content: message.content })),
    temperature: params.temperature ?? 0.7,
    top_p: params.topP ?? 0.9,
    max_tokens: params.maxTokens ?? 2048,
    stop: params.stop,
    stream,
  };
  if (params.seed !== undefined) body.seed = params.seed;
  if (stream) {
    // Ask for the final usage frame. A server that does not support it simply omits
    // `usage`, which the Dashboard renders as "not reported".
    body.stream_options = { include_usage: true };
  }
  return body;
}

/**
 * POST a chat completion and return the reply.
 *
 * With `onToken` the reply is streamed and accumulated; without it the request is a single
 * round trip. `onUsage` receives the reported counts only — a server that reports none
 * leaves them absent, which is the rule every adapter in this app follows.
 */
export async function openAiChat(
  target: OpenAiTarget,
  body: Record<string, unknown>,
  onToken?: (token: string) => void,
  onUsage?: (usage: GenerationTokenUsage) => void,
): Promise<string> {
  const response = await fetch(`${target.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: target.headers(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`${target.label} API error (${response.status}): ${error}`);
  }

  if (!onToken) {
    const data = (await response.json()) as OpenAiUsagePayload & {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const usage = usageFromOpenAi(data);
    if (usage) onUsage?.(usage);
    return data.choices?.[0]?.message?.content ?? '';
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
      // Servers interleave keep-alive and comment events; skip what is not JSON.
    }
  }

  if (usage) onUsage?.(usage);
  return fullContent;
}

/** One entry from `GET /models`. */
export interface OpenAiModelEntry {
  id: string;
  name?: string;
  contextLength?: number;
}

/**
 * The model list, unfiltered.
 *
 * Filtering is the caller's: the cloud providers hide embeddings and audio models
 * (`catalogFilter`), while a local server's list is exactly what it serves.
 */
export async function fetchOpenAiModels(target: OpenAiTarget): Promise<OpenAiModelEntry[]> {
  const response = await fetch(`${target.baseUrl}/models`, { headers: target.headers(false) });
  if (!response.ok) {
    throw new Error(`${target.label} API error (${response.status})`);
  }

  const data = (await response.json()) as {
    data?: Array<{ id?: string; name?: string; context_length?: number }>;
  };

  return (data.data ?? [])
    .filter((entry): entry is { id: string; name?: string; context_length?: number } => typeof entry.id === 'string')
    .map((entry) => ({
      id: entry.id,
      ...(entry.name !== undefined ? { name: entry.name } : {}),
      ...(entry.context_length !== undefined ? { contextLength: entry.context_length } : {}),
    }));
}
