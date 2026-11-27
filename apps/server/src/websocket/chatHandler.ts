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
  Skill,
  TextGenerationParams,
  Workflow,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { selfOrigin } from '../services/selfOrigin.js';
import { craftRegistry } from '../services/craft/index.js';
import type { CraftAgentApp } from '../services/craft/craftRegistry.js';
import { craftAppsForAgent } from '../services/craft/agentCraftAccess.js';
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

/**
 * The capabilities section of an agent's system message.
 *
 * The tool definitions themselves reach the model through the tool loop, but a model asked "what
 * can you do?" has no way to read them back — and without this section it cannot even see the
 * distinction between a skill and a workflow. Listing names and descriptions here is what makes
 * the agent able to answer the question and to pick the right tool on the first round.
 */
function agentCapabilitiesContext(
  agent: Agent,
  skills: Skill[],
  workflows: Workflow[],
  craftApps: CraftAgentApp[],
  mcpServers: Array<{ id: string; name: string; tools: McpToolInfo[] }>,
  subagents: Agent[],
): string {
  /**
   * Long descriptions are clamped: this text lives in every agent turn's system prompt, and a
   * bloated one is what pushes a small context window past the context-shift strategy's limit.
   */
  const MAX_LINE_CHARS = 220;
  const MAX_TOTAL_CHARS = 2_400;
  const fit = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

  const lines = [
    `You are ${agent.name} (${agent.role}). You have access to the capabilities below; call the matching tool with concrete arguments when a request needs one.`,
  ];
  if (skills.length > 0) {
    lines.push(
      'Skills:',
      ...skills.map(
        (skill) => `- ${fit(`${skill.name} — ${skill.description || 'No description provided.'}`, MAX_LINE_CHARS)}`,
      ),
    );
  }
  if (workflows.length > 0) {
    lines.push(
      'Workflows:',
      ...workflows.map(
        (workflow) =>
          `- ${fit(`${workflow.name} — ${workflow.description || 'No description provided.'}`, MAX_LINE_CHARS)}`,
      ),
    );
  }
  if (craftApps.length > 0) {
    lines.push(
      'Craft apps:',
      ...craftApps.map(
        (app) => `- ${fit(app.name, MAX_LINE_CHARS)}: ${app.tools.map((tool) => tool.title ?? tool.name).join(', ')}`,
      ),
    );
  }
  if (mcpServers.length > 0) {
    lines.push(
      'MCP servers:',
      ...mcpServers.map(
        (server) =>
          `- ${fit(server.name, MAX_LINE_CHARS)}: ${server.tools.map((tool) => tool.title ?? tool.name).join(', ')}`,
      ),
    );
  }
  if (subagents.length > 0) {
    lines.push('Other agents you can delegate work to:', ...subagents.map((sub) => `- ${sub.name} (${sub.role})`));
  }
  const capabilities = agent.capabilities;
  const permissions: string[] = [];
  if (capabilities.skillRead) permissions.push('read skills');
  if (capabilities.skillCreate) permissions.push('create skills');
  if (capabilities.skillUpdate) permissions.push('edit skills');
  if (capabilities.skillDelete) permissions.push('delete skills');
  if (capabilities.projectRead) permissions.push('read project nodes');
  if (capabilities.projectWrite) permissions.push('edit project nodes');
  if (permissions.length > 0) lines.push(`Studio permissions: ${permissions.join(', ')}.`);

  const joined = lines.join('\n');
  if (joined.length <= MAX_TOTAL_CHARS) return joined;
  return `${joined.slice(0, MAX_TOTAL_CHARS - 60)}…\n(… capabilities list truncated — every tool is still callable.)`;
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
   * The Craft apps this turn may call.
   *
   * `agentApps()` only names apps that are **enabled and already hold a session** — the Studio does
   * not spawn an engine because a model might want one — so an empty list is the normal state until
   * someone presses Connect in the Integrations panel.
   */
  const craftApps = craftAppsForAgent(craftRegistry.agentApps(), agent?.craftAppIds);

  // MCP servers are loaded lazily for the same reason RAG is: a plain chat must not pull the host
  // (and its database handle) into every request, and the unit tests keep their small db mock.
  let mcpServers: Array<{ id: string; name: string; tools: McpToolInfo[] }> = [];
  let mcpCall: ((serverId: string, tool: string, args: Record<string, unknown>) => Promise<McpToolResult>) | undefined;
  if (!payload.planMode && toolAdapter && agent && mcpServerRepository.list().some((entry) => entry.enabled)) {
    try {
      const host = await import('../services/mcp/mcpHost.js');
      mcpServers = await host.agentServers();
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
    agent ? agentCapabilitiesContext(agent, skills, workflows, craftApps, mcpServers, subagents) : '',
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
