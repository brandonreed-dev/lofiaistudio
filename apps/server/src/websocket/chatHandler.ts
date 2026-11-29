import { WebSocket } from 'ws';
import { asVisionCapable, type ChatCapableAdapter, type ToolCapableAdapter } from '../adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';
import type {
  Agent,
  ChatFileReference,
  ChatImageAttachment,
  ChatMessage,
  CraftAppId,
  GenerationTokenUsage,
  McpToolInfo,
  McpToolResult,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { craftAccessForAgent, craftRegistry } from '../services/craft/index.js';
import { agentCapabilitiesContext, type AgentIntegrations } from '../agentTools/agentCapabilities.js';
import { agentRepository, mcpServerRepository } from '../services/repositories/index.js';
import { recordUsage } from '../services/usage/usageRecorder.js';
import { finishAgentRun, startAgentRun, updateAgentRunProgress } from '../services/agents/agentRunRecorder.js';
import { recordToolApproval } from '../services/agents/toolApprovalRecorder.js';
import { createApprovalBroker } from './toolApprovals.js';
import type { AgentApprovalRequest } from '../agentTools/runner.js';
import { createLogger } from '../services/logger.js';
import { buildFileReferenceContext } from '../services/fileReferences.js';
import { invokeSubagentForAgentChat } from '../agentTools/subagentTools.js';

const log = createLogger('chat');

/**
 * Plan mode is enforced on the server, not just described to the model.
 *
 * The prompt asks for a plan, and the handler below skips the tool loop entirely, so a plan-mode
 * turn cannot run a skill, workflow or Craft app even if the model asks to.
 */
const PLAN_MODE_PROMPT =
  'You are in plan mode. Do not call tools, run skills or change anything. Return a concise, numbered plan with the steps you would take, any decisions needed, and what you would verify. End by asking for approval to execute.';

/**
 * The one structured block Chat renders as buttons.
 *
 * Kept out of the system message unless the client opts in (`allowChoices`), so a plain API
 * caller's prompt is unchanged.
 */
const CHOICES_PROMPT =
  'When you need the user to make a choice, end your reply with a fenced block exactly like:\n```choices\nFirst option\nSecond option\n```\nOffer 2–5 short options. Do not use the block for anything else.';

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
  /** Storage/project files the prompt references by path; read for this turn only. */
  references?: ChatFileReference[];
  /** Ask for a plan only; tools are skipped for this turn. */
  planMode?: boolean;
  /** Ask the model to use the structured `choices` block for decisions. */
  allowChoices?: boolean;
  /** Indexed vector collections to retrieve from for this turn. */
  ragCollectionIds?: string[];
  /** Images attached for this turn; sent transiently and never stored on the message. */
  images?: ChatImageAttachment[];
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
    /** The registry retrieval uses to embed the query; absent disables RAG. */
    adapterRegistry?: import('../adapters/index.js').AdapterRegistry;
  },
) {
  const { modelId, messages, params: rawParams, requestId, systemPrompt, agentId } = payload;
  let params = rawParams ?? {};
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
  // The agent's own window wins over the chat's Parameters value: "each agent gets its own
  // context length" is the point of the Configure field. Absent means the request's value stands.
  if (agent?.contextLength) {
    params = { ...params, contextLength: agent.contextLength };
  }
  const skills = loadEnabledAgentSkills(agentIdStr);
  const workflows = loadEnabledAgentWorkflows(agentIdStr);
  const subagents = agent?.subagentIds?.length
    ? agentRepository
        .list()
        .filter(
          (candidate) =>
            candidate.id !== agent.id && candidate.status !== 'disabled' && agent.subagentIds?.includes(candidate.id),
        )
    : [];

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

  /**
   * The integrations this turn may call, and the ones it asked for but cannot.
   *
   * `craftAccessForAgent` with `ensure` opens an app only when the agent was **explicitly granted**
   * it. That is the distinction the old code missed: a human grant is the opt-in, so the Studio still
   * does not spawn all 17 apps because a model might want one — and an app enabled but left idle by
   * the ten-minute session timer is repaired on the next turn instead of silently disappearing.
   */
  const canUseTools = Boolean(!payload.planMode && toolAdapter && agent);
  const integrations: AgentIntegrations = {
    craft: { ready: [], unavailable: [] },
    mcp: { ready: [], unavailable: [] },
  };
  if (agent) {
    if (agent.craftAppIds === undefined) {
      // Legacy rows keep the exact previous path: ready apps, read synchronously, no session spawns.
      integrations.craft = { ready: craftRegistry.agentApps(), unavailable: [] };
    } else {
      try {
        integrations.craft = await craftAccessForAgent(agent.craftAppIds, { ensure: canUseTools });
      } catch (error) {
        log.warn(
          `Craft availability could not be read for this turn: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  const craftApps = integrations.craft.ready;

  // MCP servers are loaded lazily for the same reason RAG is: a plain chat must not pull the host
  // (and its database handle) into every request, and the unit tests keep their small db mock.
  let mcpServers: Array<{ id: string; name: string; tools: McpToolInfo[] }> = [];
  let mcpCall: ((serverId: string, tool: string, args: Record<string, unknown>) => Promise<McpToolResult>) | undefined;
  let hasConfiguredMcp = false;
  try {
    hasConfiguredMcp =
      mcpServerRepository.list().some((entry) => entry.enabled) || (agent?.mcpServerIds?.length ?? 0) > 0;
  } catch (error) {
    // A directory read that fails is no MCP tools, not a failed chat.
    log.warn(`MCP servers could not be read for this turn: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (canUseTools && agent && hasConfiguredMcp) {
    try {
      const host = await import('../services/mcp/mcpHost.js');
      const report = await host.agentServerReport(agent.mcpServerIds);
      integrations.mcp = { ready: report.servers, unavailable: report.unavailable };
      mcpServers = report.servers;
      mcpCall = host.callTool;
    } catch (error) {
      log.warn(`MCP servers unavailable for this turn: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Referenced files are read for this turn only and folded into the system message, so the
  // transcript keeps the path (on the user message) rather than a second copy of the contents.
  const referenceContext = buildFileReferenceContext(payload.references ?? []);
  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
  // Loaded lazily: a chat without RAG must not pull the vector index (and its database handle)
  // into every websocket request or into the handler's unit tests.
  let ragContext = '';
  if (options?.adapterRegistry && payload.ragCollectionIds && payload.ragCollectionIds.length > 0) {
    const { buildRagContext } = await import('../services/chatRag.js');
    ragContext = await buildRagContext(
      options.adapterRegistry,
      payload.ragCollectionIds,
      String(lastUserMessage?.content ?? ''),
    );
  }
  const visionAdapter = asVisionCapable(adapter);
  const images = payload.images ?? [];
  const imageNote =
    images.length > 0 && !visionAdapter
      ? `The user attached ${images.length} image${images.length === 1 ? '' : 's'} (${images.map((image) => image.name).join(', ')}), but this runtime cannot see images.`
      : '';
  const systemContent = [
    systemPrompt,
    agent ? agentCapabilitiesContext(agent, skills, workflows, integrations, subagents) : '',
    payload.planMode ? PLAN_MODE_PROMPT : '',
    payload.allowChoices ? CHOICES_PROMPT : '',
    imageNote,
    referenceContext,
    ragContext,
  ]
    .filter((part): part is string => Boolean(part))
    .join('\n\n');
  const messagesWithSystem = systemContent
    ? [{ role: 'system' as const, content: systemContent, id: 'system', timestamp: new Date() }, ...messages]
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

  if (
    !payload.planMode &&
    toolAdapter &&
    (skills.length > 0 ||
      workflows.length > 0 ||
      hasAgentCapabilities ||
      craftApps.length > 0 ||
      subagents.length > 0 ||
      mcpServers.length > 0)
  ) {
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
        ...(subagents.length > 0
          ? {
              subagents,
              subagentRun: (target: Agent, task: string) => invokeSubagentForAgentChat(target, { task }, apiBaseUrl),
            }
          : {}),
        ...(mcpCall ? { mcpServers, mcpCall } : {}),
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
    const result =
      images.length > 0 && visionAdapter
        ? await visionAdapter.chatWithImages(
            modelId,
            messagesWithSystem,
            params,
            images,
            sendToken,
            onUsage,
            options?.signal ?? run?.signal,
          )
        : await adapter.chat(modelId, messagesWithSystem, params, sendToken, onUsage, options?.signal ?? run?.signal);
    sendComplete(result);
    record('completed');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    sendError(message);
    record('failed', message);
  }
}
