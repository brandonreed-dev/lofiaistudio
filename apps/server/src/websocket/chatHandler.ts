import { WebSocket } from 'ws';
import { OllamaAdapter } from '../adapters/ollama.js';
import type { ChatCapableAdapter } from '../adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';
import type { ChatMessage, GenerationTokenUsage, TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { agentRepository } from '../services/repositories/index.js';
import { recordUsage } from '../services/usage/usageRecorder.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('chat');

/**
 * `ChatCapableAdapter` (the streaming-chat contract) lives in `adapters/base.ts`,
 * next to the adapter interfaces it narrows from.
 */

interface ChatPayload {
  modelId: string;
  messages: ChatMessage[];
  params?: TextGenerationParams;
  requestId: string;
  systemPrompt?: string;
  agentId?: string;
  /** Provider chosen in the UI (local runtime id or cloud provider id). */
  provider?: string;
}

export async function handleChatMessage(
  ws: WebSocket,
  payload: ChatPayload,
  adapter: ChatCapableAdapter,
  port: string | number,
  ollamaAdapter?: OllamaAdapter,
  options?: { signal?: AbortSignal; provider?: string },
) {
  const { modelId, messages, params: rawParams, requestId, systemPrompt, agentId } = payload;
  const params = rawParams ?? {};
  const startedAt = Date.now();
  let reported: GenerationTokenUsage | undefined;

  /** One usage row per user request, whichever path served it. */
  const record = (status: 'completed' | 'failed', error?: string) => {
    recordUsage({
      modality: 'text',
      operation: 'chat',
      source: 'chat',
      modelId,
      ...(options?.provider ? { runtime: options.provider } : {}),
      status,
      durationMs: Date.now() - startedAt,
      ...(reported ? { tokens: reported } : {}),
      ...(error ? { error } : {}),
    });
  };
  const onUsage = (usage: GenerationTokenUsage) => {
    reported = usage;
  };

  const messagesWithSystem = systemPrompt
    ? [{ role: 'system' as const, content: systemPrompt, id: 'system', timestamp: new Date() }, ...messages]
    : messages;

  const apiBaseUrl = selfOrigin(port);
  const agentIdStr = typeof agentId === 'string' ? agentId : undefined;
  const agent = agentIdStr ? agentRepository.list().find((a) => a.id === agentIdStr) : undefined;
  const skills = loadEnabledAgentSkills(agentIdStr);
  const workflows = loadEnabledAgentWorkflows(agentIdStr);

  const sendToken = (token: string) => {
    ws.send(JSON.stringify({ type: 'token', requestId, token }));
  };
  const sendError = (error: string) => {
    // The console is the only server-side trace of a failed chat (a client
    // toast is easy to miss), so failures are logged with their model.
    log.warn(`Chat request failed for model '${modelId}': ${error}`);
    ws.send(JSON.stringify({ type: 'error', requestId, error }));
  };
  const sendComplete = (content: string) => {
    ws.send(JSON.stringify({ type: 'complete', requestId, content }));
  };

  const hasAgentCapabilities =
    agent &&
    (agent.capabilities?.skillRead ||
      agent.capabilities?.skillCreate ||
      agent.capabilities?.skillUpdate ||
      agent.capabilities?.skillDelete);

  if (ollamaAdapter && (skills.length > 0 || workflows.length > 0 || hasAgentCapabilities)) {
    try {
      const baseMessages = messagesWithSystem
        .filter((m) => ['system', 'user', 'assistant'].includes(m.role))
        .map((m) => ({
          role: m.role as 'system' | 'user' | 'assistant',
          content: String(m.content ?? ''),
        }));

      const result = await runAgentToolChat({
        adapter: ollamaAdapter,
        modelId,
        baseMessages,
        params,
        skills,
        workflows,
        ...defined('agent', agent),
        apiBaseUrl,
        onToken: sendToken,
        onUsage,
      });

      sendComplete(result);
      record('completed');
    } catch (toolErr) {
      log.warn({ detail: toolErr }, 'Tool-based agent chat failed, falling back to plain chat:');
      try {
        const result = await adapter.chat(modelId, messagesWithSystem, params, sendToken, onUsage);
        sendComplete(result);
        record('completed');
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        sendError(message);
        record('failed', message);
      }
    }
    return;
  }

  try {
    const result = await adapter.chat(modelId, messagesWithSystem, params, sendToken, onUsage, options?.signal);
    sendComplete(result);
    record('completed');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    sendError(message);
    record('failed', message);
  }
}
