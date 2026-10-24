import { WebSocket } from 'ws';
import { OllamaAdapter } from '../adapters/ollama.js';
import type { ChatCapableAdapter } from '../adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';
import type { ChatMessage, GenerationTokenUsage, TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { agentRepository } from '../services/repositories/index.js';
import { recordUsage } from '../services/usage/usageRecorder.js';
import { finishAgentRun, startAgentRun, updateAgentRunProgress } from '../services/agents/agentRunRecorder.js';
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
  /** Chat session the message belongs to, recorded on the agent run. */
  sessionId?: string;
  /** Provider chosen in the UI (local runtime id or cloud provider id). */
  provider?: string;
}

/**
 * What the agent was asked to do, for the run record.
 *
 * The user's own words, trimmed to a label — reconstructing a summary later would
 * be a second, lossier description of a message we already have.
 */
function runLabel(messages: ChatMessage[]): string {
  const last = [...messages].reverse().find((message) => message.role === 'user');
  const text = String(last?.content ?? '').trim();
  return text ? text.slice(0, 200) : 'Chat message';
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
  /** Model rounds the tool loop completed — a run's only real progress signal. */
  let rounds: number | undefined;

  const apiBaseUrl = selfOrigin(port);
  const agentIdStr = typeof agentId === 'string' ? agentId : undefined;
  const agent = agentIdStr ? agentRepository.list().find((a) => a.id === agentIdStr) : undefined;
  const skills = loadEnabledAgentSkills(agentIdStr);
  const workflows = loadEnabledAgentWorkflows(agentIdStr);

  /**
   * The run record, when an agent is behind the message.
   *
   * A plain model chat has no agent doing the work, so it writes a usage row and
   * no run: the Agents panel counts agent work, not every text generation.
   */
  const run = agent
    ? startAgentRun({
        agentId: agent.id,
        label: runLabel(messages),
        trigger: 'chat',
        modelId,
        ...defined('runtime', options?.provider),
        ...defined('sessionId', typeof payload.sessionId === 'string' ? payload.sessionId : undefined),
      })
    : undefined;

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
    if (!run) return;
    // A request the client stopped is a cancellation, not a fault: the socket
    // close aborts the same controller the panel's Stop would.
    finishAgentRun(run.run.id, {
      status: status === 'completed' ? 'completed' : run.signal.aborted ? 'cancelled' : 'failed',
      ...defined('rounds', rounds),
      ...defined('tokens', reported),
      ...defined('error', error),
    });
  };
  const onUsage = (usage: GenerationTokenUsage) => {
    reported = usage;
  };

  const messagesWithSystem = systemPrompt
    ? [{ role: 'system' as const, content: systemPrompt, id: 'system', timestamp: new Date() }, ...messages]
    : messages;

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
        // The agent run's own session, so a skill's run row and the agent's run row name
        // the same conversation rather than two copies that could drift.
        ...defined('sessionId', run?.run.sessionId),
        apiBaseUrl,
        onToken: sendToken,
        onUsage,
        // The socket's abort controller, so a Stop (or a closed tab) ends the
        // loop instead of letting it spend CPU on a reply nobody will receive.
        ...defined('signal', run?.signal),
        onRound: (completed) => {
          rounds = completed;
          if (run) updateAgentRunProgress(run.run.id, completed);
        },
      });

      sendComplete(result);
      record('completed');
    } catch (toolErr) {
      log.warn({ detail: toolErr }, 'Tool-based agent chat failed, falling back to plain chat:');
      try {
        const result = await adapter.chat(
          modelId,
          messagesWithSystem,
          params,
          sendToken,
          onUsage,
          options?.signal ?? run?.signal,
        );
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
    const result = await adapter.chat(
      modelId,
      messagesWithSystem,
      params,
      sendToken,
      onUsage,
      options?.signal ?? run?.signal,
    );
    sendComplete(result);
    record('completed');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    sendError(message);
    record('failed', message);
  }
}
