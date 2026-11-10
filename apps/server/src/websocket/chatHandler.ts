import { WebSocket } from 'ws';
import type { ChatCapableAdapter, ToolCapableAdapter } from '../adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';
import type { ChatMessage, CraftAppId, GenerationTokenUsage, TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { craftRegistry } from '../services/craft/index.js';
import { agentRepository } from '../services/repositories/index.js';
import { recordUsage } from '../services/usage/usageRecorder.js';
import { finishAgentRun, startAgentRun, updateAgentRunProgress } from '../services/agents/agentRunRecorder.js';
import { recordToolApproval } from '../services/agents/toolApprovalRecorder.js';
import { createApprovalBroker } from './toolApprovals.js';
import type { AgentApprovalRequest } from '../agentTools/runner.js';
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
  toolAdapter?: ToolCapableAdapter,
  options?: {
    signal?: AbortSignal;
    provider?: string;
    /** How long a held tool call waits. A test sets this; production takes the module default. */
    approvalTimeoutMs?: number;
  },
) {
  const { modelId, messages, params: rawParams, requestId, systemPrompt, agentId } = payload;
  const params = rawParams ?? {};
  const startedAt = Date.now();
  let reported: GenerationTokenUsage | undefined;
  /** Model rounds the tool loop completed — a run's only real progress signal. */
  let rounds: number | undefined;
  /**
   * Releases every call still waiting for an answer.
   *
   * A box rather than a `let`: `record` is defined before the broker exists (and only an agent can hold a
   * call), so the terminal path needs somewhere to look that is already there.
   */
  const heldCalls: { dispose?: (() => void) | undefined } = {};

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
    heldCalls.dispose?.();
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

  /**
   * The approval broker for this request, when there is an agent to ask about.
   *
   * Its rows are written here rather than inside the runner: the runner knows the policy, this knows the
   * agent's name and the session, and the activity log needs both. `requested` is logged when the card is
   * sent, so a call the user never answers still has a record that it was asked.
   */
  const approvals = agent
    ? createApprovalBroker(ws, {
        requestId,
        // The *request's* signal, not the run's: this is the one the socket layer aborts when the
        // client stops or closes, which is exactly "nobody is left to answer".
        ...defined('signal', options?.signal),
        ...defined('timeoutMs', options?.approvalTimeoutMs),
        onDecision: (request, approved, reason) => {
          recordToolApproval({
            outcome: approved ? 'granted' : 'skipped',
            agentId: agent.id,
            agentName: agent.name,
            toolName: request.name,
            kind: request.kind,
            reason: approved ? request.reason : reason,
            sessionId: run?.run.sessionId,
          });
        },
      })
    : undefined;
  heldCalls.dispose = () => approvals?.dispose();

  /** Ask, and log the request before it can be answered. */
  const approve =
    agent && approvals
      ? (request: AgentApprovalRequest) => {
          recordToolApproval({
            outcome: 'requested',
            agentId: agent.id,
            agentName: agent.name,
            toolName: request.name,
            kind: request.kind,
            reason: request.reason,
            sessionId: run?.run.sessionId,
          });
          return approvals.approve(request);
        }
      : undefined;

  /**
   * The Craft apps this turn may call.
   *
   * `agentApps()` only names apps that are **enabled and already hold a session** — the Studio does
   * not spawn an engine because a model might want one — so an empty list is the normal state until
   * someone presses Connect in the Integrations panel.
   */
  const craftApps = craftRegistry.agentApps();

  if (toolAdapter && (skills.length > 0 || workflows.length > 0 || hasAgentCapabilities || craftApps.length > 0)) {
    try {
      const baseMessages = messagesWithSystem
        .filter((m) => ['system', 'user', 'assistant'].includes(m.role))
        .map((m) => ({
          role: m.role as 'system' | 'user' | 'assistant',
          content: String(m.content ?? ''),
        }));

      const result = await runAgentToolChat({
        adapter: toolAdapter,
        modelId,
        baseMessages,
        params,
        skills,
        workflows,
        ...defined('agent', agent),
        // The Craft tools an agent may call, and the one way they run. Both are injected so the loop
        // stays free of the registry; an empty list leaves the tool surface exactly as it was.
        ...(craftApps.length > 0
          ? {
              craftApps,
              craftCall: (appId: CraftAppId, tool: string, args: Record<string, unknown>) =>
                craftRegistry.callTool(appId, tool, args),
            }
          : {}),
        // The agent run's own session, so a skill's run row and the agent's run row name
        // the same conversation rather than two copies that could drift.
        ...defined('sessionId', run?.run.sessionId),
        apiBaseUrl,
        onToken: sendToken,
        onUsage,
        // The gate. Absent on every other surface, which is why a room or a schedule cannot mutate
        // anything: nothing can say yes, and a question nobody answers is a no.
        ...defined('approve', approve),
        /**
         * Each tool call, as a frame.
         *
         * This is what makes "the agent used a skill" a record rather than a claim: the web persists
         * these onto the message, and the indicator it has always had finally has data. Arguments are
         * not sent — a skill input can carry a mailbox body, and these are stored.
         */
        onTool: (event) => {
          if (event.status === 'started') {
            ws.send(JSON.stringify({ type: 'tool_call', requestId, callId: event.callId, name: event.name }));
            return;
          }
          ws.send(
            JSON.stringify({
              type: 'tool_result',
              requestId,
              callId: event.callId,
              name: event.name,
              status: event.status,
              ...defined('durationMs', event.durationMs),
              ...defined('error', event.error),
            }),
          );
        },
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
