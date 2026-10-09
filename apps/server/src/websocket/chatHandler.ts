import { WebSocket } from 'ws';
import { OllamaAdapter } from '../adapters/ollama.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';
import type { ChatMessage, TextGenerationParams } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { agentRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';

const log = createLogger('chat');

/**
 * Minimal contract `handleChatMessage` needs from a runtime.
 *
 * Both local `TextAdapter`s and cloud `CloudAdapter`s satisfy it, which lets
 * the same streaming handler serve local runtimes and cloud providers without
 * casts or wrapper objects.
 */
export interface ChatCapableAdapter {
  chat(
    modelId: string,
    messages: ChatMessage[],
    params: TextGenerationParams,
    onToken?: (token: string) => void,
    /** Aborted when the client disconnects or the request times out. */
    signal?: AbortSignal
  ): Promise<string>;
}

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
  options?: { signal?: AbortSignal }
) {
  const { modelId, messages, params: rawParams, requestId, systemPrompt, agentId } = payload;
  const params = rawParams ?? {};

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

  const hasAgentCapabilities = agent && (
    agent.capabilities?.skillRead ||
    agent.capabilities?.skillCreate ||
    agent.capabilities?.skillUpdate ||
    agent.capabilities?.skillDelete
  );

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
        agent,
        apiBaseUrl,
        onToken: sendToken,
      });

      sendComplete(result);
    } catch (toolErr) {
      log.warn({ detail: toolErr }, 'Tool-based agent chat failed, falling back to plain chat:');
      try {
        const result = await adapter.chat(modelId, messagesWithSystem, params, sendToken);
        sendComplete(result);
      } catch (error) {
        sendError(error instanceof Error ? error.message : 'Unknown error');
      }
    }
    return;
  }

  try {
    const result = await adapter.chat(modelId, messagesWithSystem, params, sendToken, options?.signal);
    sendComplete(result);
  } catch (error) {
    sendError(error instanceof Error ? error.message : 'Unknown error');
  }
}
