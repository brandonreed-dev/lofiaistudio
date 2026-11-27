import type {
  ChatImageAttachment,
  ChatMessage,
  GenerationTokenUsage,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { readSseData, SSE_DONE } from './sse.js';
import type { ToolRoundMessage, ToolRoundResult } from './base.js';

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
  images?: ChatImageAttachment[],
): Record<string, unknown> {
  const mapped = messages.map((message) => ({ role: message.role, content: message.content as unknown }));
  if (images && images.length > 0) {
    const last = mapped[mapped.length - 1];
    if (last && last.role === 'user') {
      last.content = [
        { type: 'text', text: String(last.content ?? '') },
        ...images.map((image) => ({
          type: 'image_url',
          image_url: { url: image.dataUrl },
        })),
      ];
    }
  }
  const body: Record<string, unknown> = {
    model: modelId,
    messages: mapped,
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

/**
 * A tool round on the same wire — the OpenAI half of `ToolCapableAdapter`.
 *
 * Everything above speaks chat; this speaks the *tool* half of the same protocol, and it is here for the
 * reason the streaming loop is here: six cloud providers and the local OpenAI-compatible runtime are one
 * protocol, and a seventh copy of `tool_calls` handling is a seventh place for it to drift. The caller
 * owns the body (its provider knobs) and this owns the shape.
 */

/** One wire `tool_calls` entry, as an OpenAI-compatible server reports it. */
interface OpenAiWireToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

/**
 * The neutral contract's turns → OpenAI's wire shape.
 *
 * Two differences from Ollama, and both matter: a tool result identifies its call with `tool_call_id`
 * (there is no `name` field), and a function call must carry `type: 'function'`.
 */
export function openAiToolMessages(messages: ToolRoundMessage[]): Array<Record<string, unknown>> {
  return messages.map((message) => {
    const out: Record<string, unknown> = { role: message.role };
    if (message.content !== undefined) out.content = message.content;
    if (message.toolCalls?.length) {
      out.tool_calls = message.toolCalls.map((call) => ({
        ...defined('id', call.id),
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      }));
    }
    if (message.toolCallId) out.tool_call_id = message.toolCallId;
    return out;
  });
}

/** Request body for a tool round on `/chat/completions`. `tools` is omitted when empty — some servers 400 on `[]`. */
export function openAiToolBody(
  modelId: string,
  messages: ToolRoundMessage[],
  params: TextGenerationParams,
  tools?: unknown[],
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: modelId,
    messages: openAiToolMessages(messages),
    temperature: params.temperature ?? 0.7,
    top_p: params.topP ?? 0.9,
    max_tokens: params.maxTokens ?? 2048,
    stop: params.stop,
    // One round per call: the loop decides when the next one starts, because the tool results have to
    // run before it.
    stream: false,
  };
  if (params.seed !== undefined) body.seed = params.seed;
  if (tools && tools.length > 0) body.tools = tools;
  return body;
}

/**
 * POST one tool round and answer in the neutral contract.
 *
 * A round with no tool calls and no content is still a round — the loop reads `content ?? ''` and ends the
 * reply — so this never throws for an empty answer, only for a transport or API failure.
 */
export async function openAiToolRound(
  target: OpenAiTarget,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ToolRoundResult> {
  const init: RequestInit = {
    method: 'POST',
    headers: target.headers(),
    body: JSON.stringify(body),
  };
  if (signal) init.signal = signal;

  const response = await fetch(`${target.baseUrl}/chat/completions`, init);
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`${target.label} API error (${response.status}): ${error}`);
  }

  const data = (await response.json()) as OpenAiUsagePayload & {
    choices?: Array<{
      message?: { role?: string; content?: string | null; tool_calls?: OpenAiWireToolCall[] };
    }>;
  };
  const message = data.choices?.[0]?.message;
  const usage = usageFromOpenAi(data);

  const round: ToolRoundMessage = { role: 'assistant' };
  // A tool-call turn reports `content: null`, which is not the same as "". Both are left out.
  if (message?.content) round.content = message.content;
  if (message?.tool_calls?.length) {
    round.toolCalls = message.tool_calls
      .filter((call) => Boolean(call.function?.name))
      .map((call) => ({
        ...defined('id', call.id),
        name: String(call.function?.name),
        arguments: call.function?.arguments ?? '{}',
      }));
  }

  return { message: round, ...(usage ? { usage } : {}) };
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
