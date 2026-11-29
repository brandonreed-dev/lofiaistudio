import type {
  Agent,
  CraftAppId,
  CraftToolResult,
  McpToolInfo,
  McpToolResult,
  Skill,
  Workflow,
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { ToolCapableAdapter, ToolRoundMessage, UsageListener } from '../adapters/base.js';
import type { CraftAgentApp } from '../services/craft/craftRegistry.js';
import { MAX_TOOL_ROUNDS, MGMT_MUTATION_TOOL_IDS, MGMT_SKILL_READ, TOOL_SYSTEM_HINT } from './constants.js';
import { buildOllamaToolsFromSkills, invokeSkillForAgentChat } from './skillTools.js';
import { buildOllamaToolsFromWorkflows, invokeWorkflowForAgentChat } from './workflowTools.js';
import { buildCraftTools, invokeCraftTool } from './craftTools.js';
import { handleUserMgmtIntent, managementIntentToolName, safeBuildManagementTools } from './managementTools.js';
import { safeBuildProjectTools } from './projectTools.js';
import { buildSubagentTool, resolveSubagent, SUBAGENT_RUN } from './subagentTools.js';
import { decideToolCall, type ToolApprovalKind } from './toolPolicy.js';
import { chunkTextForStream, extractQuotedName, findSkillByIdOrName } from './utils.js';
import { skillRepository } from '../services/repositories/index.js';
import { createLogger } from '../services/logger.js';
const log = createLogger('agent-tools');

/** A stable tool name per (server, tool), so the transcript can say which server answered. */
function mcpToolName(serverId: string, tool: string): string {
  return `mcp_${serverId.replace(/[^a-zA-Z0-9]/g, '_')}_${tool.replace(/[^a-zA-Z0-9]/g, '_')}`;
}

/** The MCP tools an agent may call, one entry per tool with its server id. */
function buildMcpTools(servers: Array<{ id: string; name: string; tools: McpToolInfo[] }>): {
  tools: unknown[];
  toolNameToEntry: Map<string, { serverId: string; tool: McpToolInfo }>;
} {
  const tools: unknown[] = [];
  const toolNameToEntry = new Map<string, { serverId: string; tool: McpToolInfo }>();
  for (const server of servers) {
    for (const tool of server.tools) {
      const name = mcpToolName(server.id, tool.name);
      toolNameToEntry.set(name, { serverId: server.id, tool });
      tools.push({
        type: 'function',
        function: {
          name,
          description: `${server.name} · ${tool.title ?? tool.name}. ${tool.description ?? ''}`.trim(),
          parameters: tool.inputSchema ?? { type: 'object', properties: {} },
        },
      });
    }
  }
  return { tools, toolNameToEntry };
}

export interface AgentToolChatOptions {
  /**
   * The adapter's tool round.
   *
   * `ToolCapableAdapter` (in `adapters/base.ts`), not `OllamaAdapter`: the loop reads a neutral
   * `ToolRoundMessage`, so which protocol serves it is the adapter's business. That is what lets a
   * second runtime answer tool rounds without this file changing.
   */
  adapter: ToolCapableAdapter;
  modelId: string;
  baseMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  params: TextGenerationParams;
  skills: Skill[];
  workflows: Workflow[];
  /**
   * Craft tools the agent may call, assembled by the caller.
   *
   * Injected rather than read from the registry here, for the same reason `apiBaseUrl` is: the loop
   * is a pure-ish state machine over an adapter, and a unit test drives it without a process. The
   * socket passes `craftRegistry.agentApps()`, which only includes apps that are enabled **and**
   * already hold a session.
   */
  craftApps?: CraftAgentApp[];
  /** Runs one Craft tool call. Absent means no Craft tool is dispatched. */
  craftCall?: (appId: CraftAppId, tool: string, args: Record<string, unknown>) => Promise<CraftToolResult>;
  /** Other agents this agent may delegate to. Empty means no subagent tool is offered. */
  subagents?: Agent[];
  /** Runs one delegated task. Absent means the subagent tool is not offered. */
  subagentRun?: (agent: Agent, task: string) => Promise<unknown>;
  /** Ready MCP servers with their tools, for the generic host. */
  mcpServers?: Array<{ id: string; name: string; tools: McpToolInfo[] }>;
  /** Runs one MCP tool call. Absent means no MCP tools are offered. */
  mcpCall?: (serverId: string, tool: string, args: Record<string, unknown>) => Promise<McpToolResult>;
  /** Optional Agent record. If provided, management capabilities are injected as built-in tools. */
  agent?: Agent;
  /**
   * The chat session this loop belongs to, when it came from one.
   *
   * Recorded on a skill run so the Skills panel can say where a tool call came from —
   * the same provenance `AgentRun.sessionId` carries. Absent for a group room and for a
   * scheduled task, which have no chat session to name.
   */
  sessionId?: string;
  apiBaseUrl: string;
  onToken: (t: string) => void;
  /** Called once, after the loop, with the token counts summed over every model round. */
  onUsage?: UsageListener;
  /**
   * Aborted when the caller stops the run.
   *
   * Checked before each round and handed to the adapter, so a Stop stops the model
   * call in flight *and* prevents the next one — the difference between a
   * cancelled run and a run that keeps spending CPU after being cancelled.
   */
  signal?: AbortSignal;
  /**
   * Called once per tool call, before it runs and after it finishes.
   *
   * This is what turns "the agent used a skill" from a claim into a record: the socket forwards each
   * event as a `tool_call` / `tool_result` frame, and the web persists them on the message, so a
   * transcript can say which tools ran and how long they took. The **arguments are deliberately not
   * included** — a skill input can carry a mailbox body, and these events are persisted.
   */
  onTool?: (event: AgentToolEvent) => void;
  /**
   * Ask a human whether a held call may run. **A no is the only safe default.**
   *
   * The runner awaits this before anything the policy calls a write. Absent, timeout, a thrown error or
   * a cleared answer all mean *no* — `agentTools/toolPolicy.ts` decides what needs asking, and this is
   * the only thing that can say yes.
   */
  approve?: (request: AgentApprovalRequest) => Promise<boolean>;
  /**
   * Called after each completed round, with the 1-based round number.
   *
   * This is the only honest progress signal this build has: a tool-loop reply is
   * several model calls, and "round 3" is a fact where a percentage would be a
   * guess. The agent-run recorder writes it to the run row so the panel can show
   * it while the run is still going.
   */
  onRound?: (round: number) => void;
}

/** One tool call's lifecycle, as a listener sees it. Mirrors the web's `ChatToolEvent`. */
export interface AgentToolEvent {
  /** Stable per call: the model's own id when it gives one, else a derived one. */
  callId: string;
  name: string;
  /** `skipped` means the policy held the call and nothing ran. */
  status: 'started' | 'completed' | 'failed' | 'skipped';
  durationMs?: number;
  error?: string;
  /** Why a call did not run. Only ever set on `skipped`. */
  reason?: string;
}

/**
 * A call the policy holds until a human decides.
 *
 * Deliberately **not** `{ ...decision, arguments }`: the arguments never leave the server. A skill input
 * can carry a mailbox body, the card is rendered from a frame, and the decision is recorded in the
 * activity log — three places a private value should not reach to explain "this changes your skills".
 */
export interface AgentApprovalRequest {
  callId: string;
  /** The tool the model asked for, so the human knows what they are allowing. */
  name: string;
  kind: ToolApprovalKind;
  /** What it would change, in one sentence. */
  reason: string;
}

/** Token totals across tool rounds. `saw*` keeps "reported as 0" distinct from "not reported". */
interface TokenTotals {
  prompt: number;
  completion: number;
  sawPrompt: boolean;
  sawCompletion: boolean;
}

/**
 * Runs the tool-calling loop and reports the usage it can see. A single chat
 * request can be several model calls, so the counts are summed, not last-wins:
 * the reply's cost is all of the rounds it took to produce it. Runtimes that do
 * not report counts leave `onUsage` uncalled rather than reporting an inferred 0.
 */
export async function runAgentToolChat(options: AgentToolChatOptions): Promise<string> {
  const totals: TokenTotals = { prompt: 0, completion: 0, sawPrompt: false, sawCompletion: false };
  try {
    return await runAgentToolRounds(options, totals);
  } finally {
    if ((totals.sawPrompt || totals.sawCompletion) && options.onUsage) {
      try {
        options.onUsage({
          ...(totals.sawPrompt ? { prompt: totals.prompt } : {}),
          ...(totals.sawCompletion ? { completion: totals.completion } : {}),
          total: totals.prompt + totals.completion,
        });
      } catch (error) {
        // Telemetry must not turn a delivered reply into a failed chat.
        log.warn(`Usage listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

async function runAgentToolRounds(options: AgentToolChatOptions, totals: TokenTotals): Promise<string> {
  // Build tools from skills and workflows
  const { tools: skillTools, toolNameToSkillId } = buildOllamaToolsFromSkills(options.skills);
  const { tools: workflowTools, toolNameToWorkflowId } = buildOllamaToolsFromWorkflows(options.workflows);
  const { tools: craftTools, toolNameToCraft } = buildCraftTools(options.craftApps ?? []);
  const subagents = options.subagents ?? [];
  const subagentTool = options.subagentRun ? buildSubagentTool(subagents) : null;
  const mcp = options.mcpCall ? buildMcpTools(options.mcpServers ?? []) : { tools: [], toolNameToEntry: new Map() };
  const allTools = [
    ...skillTools,
    ...workflowTools,
    ...craftTools,
    ...(subagentTool ? [subagentTool] : []),
    ...mcp.tools,
  ];
  // Build management tools from agent capabilities if available
  let mgmtHandlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
  if (options.agent) {
    const mgmt = safeBuildManagementTools(options.agent);
    allTools.push(...mgmt.tools);
    mgmtHandlers = mgmt.handlers;
    // Build project management tools for agents assigned to the LoFi AI Studio reference project.
    // Agents have a `project` field that stores the project name (e.g. "LoFi AI Studio").
    if (options.agent.project === 'LoFi AI Studio') {
      const proj = safeBuildProjectTools(options.agent);
      allTools.push(...proj.tools);
      for (const [key, handler] of proj.handlers) {
        mgmtHandlers.set(key, handler);
      }
    }
  }
  // Edge case: if there are no tools at all but we entered this function, return a plain response
  if (allTools.length === 0) {
    return 'No tools are available for this agent.';
  }
  const allSkillsById = new Map(options.skills.map((s) => [s.id, s]));
  const allWorkflowsById = new Map(options.workflows.map((w) => [w.id, w]));
  /**
   * Provenance for every skill run this loop records.
   *
   * `defined` rather than `{ agentId: options.agent?.id }`: `exactOptionalPropertyTypes`
   * separates an absent key from one set to `undefined`, so the key has to stay out when
   * there is no agent or no session.
   */
  const skillOrigin = {
    ...defined('agentId', options.agent?.id),
    ...defined('sessionId', options.sessionId),
  };
  /**
   * Report a tool call's lifecycle without letting a listener break the loop.
   *
   * The same rule `onUsage` and `onRound` follow: telemetry must never turn a delivered reply into a
   * failed chat.
   */
  const emitTool = (event: AgentToolEvent) => {
    if (!options.onTool) return;
    try {
      options.onTool(event);
    } catch (error) {
      log.warn(`Tool listener failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  /**
   * Ask, and read every answer but a clear yes as no.
   *
   * Fail-closed in one place: no approver (a room, a schedule, a test), a rejection, a timeout the
   * approver turns into `false`, or a throw all leave the call unrun. The reason travels with the
   * decision so the transcript can say *why* nothing happened instead of silently dropping it.
   */
  const askApproval = async (request: AgentApprovalRequest): Promise<{ approved: boolean; reason?: string }> => {
    if (!options.approve) {
      return { approved: false, reason: 'This run has nothing to ask — so the call was skipped.' };
    }
    try {
      return (await options.approve(request))
        ? { approved: true }
        : { approved: false, reason: 'The call was not approved.' };
    } catch (error) {
      return {
        approved: false,
        reason: `The approval could not be completed, so the call was skipped: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  };
  // Snapshot of skills before any tool calls, for hallucination verification
  const skillsSnapshot = new Set(skillRepository.list().map((s) => `${s.id}:${s.name}`));
  const messages: ToolRoundMessage[] = [];
  if (options.baseMessages[0]?.role === 'system') {
    // Remove the CRITICAL RULE part from the hint since we handle this server-side now
    const cleanHint = TOOL_SYSTEM_HINT;
    messages.push({
      role: 'system',
      content: `${options.baseMessages[0].content}\n\n${cleanHint}`,
    });
    messages.push(...options.baseMessages.slice(1).map((m) => ({ role: m.role, content: m.content })));
  } else {
    messages.push({ role: 'system', content: TOOL_SYSTEM_HINT });
    messages.push(...options.baseMessages.map((m) => ({ role: m.role, content: m.content })));
  }
  // â”€â”€ Pre-process user message for management intent â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Bypass the model's inability to call Ollama function tools by intercepting
  // management requests directly from the user's text.
  const lastUserMsg = [...options.baseMessages].reverse().find((m) => m.role === 'user');
  if (lastUserMsg && options.agent) {
    // What this interception *would* run, without running it. The interceptor writes straight from
    // the user's words; a gate the loop owns would be a fiction if that path stayed open.
    const intentTool = managementIntentToolName(lastUserMsg.content, options.agent);
    if (intentTool) {
      const decision = decideToolCall({ name: intentTool, isManagementTool: true });
      if (decision.requiresApproval) {
        const callId = `intent-${intentTool}`;
        const gate = await askApproval({
          callId,
          name: intentTool,
          kind: decision.kind,
          reason: decision.reason,
        });
        if (!gate.approved) {
          emitTool({ callId, name: intentTool, status: 'skipped', ...defined('reason', gate.reason) });
          // Answered here rather than by the model: a model asked to explain a skipped management call
          // reliably describes it as done, and "nothing was changed" is the one thing to get right.
          const text = `I have not changed anything. ${decision.reason} That needs your approval, and none was given${
            gate.reason ? ` (${gate.reason.replace(/\.$/, '')})` : ''
          }. Nothing was changed.`;
          for (const chunk of chunkTextForStream(text)) {
            options.onToken(chunk);
          }
          return text;
        }
      }
    }
    const mgmtResult = handleUserMgmtIntent(lastUserMsg.content, options.agent);
    if (mgmtResult) {
      // Management intent detected and handled. Inject the result and let the model
      // generate a natural-language response based on the real outcome.
      log.info(`[runAgentToolChat] Intercepted management intent: ${mgmtResult.toolName}`);
      // Pre-seed the conversation with the tool call and its result
      messages.push({
        role: 'assistant',
        content: '',
        toolCalls: [{ name: mgmtResult.toolName, arguments: '{}' }],
      });
      messages.push({
        role: 'tool',
        content: mgmtResult.toolContent,
        name: mgmtResult.toolName,
      });
      // Update the successfulMgmtCalls tracker for the post-loop verification
      try {
        const parsed = JSON.parse(mgmtResult.toolContent) as Record<string, unknown>;
        if (parsed.success === true && MGMT_MUTATION_TOOL_IDS.has(mgmtResult.toolName)) {
          // Skill was mutated â€” update snapshot expectations
          // (We'll just let the final DB check pass since the DB actually changed)
        }
      } catch {
        // ignore
      }
      // If this was a read-only operation, just return the data directly
      if (mgmtResult.toolName === MGMT_SKILL_READ) {
        const allSkills = skillRepository.list();
        const skillName = extractQuotedName(lastUserMsg.content);
        let responseText: string;
        if (skillName) {
          const skill = findSkillByIdOrName(allSkills, skillName);
          if (skill) {
            responseText = `Yes, I can see "${skill.name}" (category: ${skill.category}, type: ${skill.executionType}, enabled: ${skill.enabled}).`;
          } else {
            responseText = `No, I don't see a skill named "${skillName}". The available skills are: ${allSkills.map((s) => `"${s.name}"`).join(', ')}.`;
          }
        } else {
          responseText = `Here are the installed skills: ${allSkills.map((s) => `"${s.name}" (${s.category}, ${s.executionType})`).join(', ')}.`;
        }
        for (const chunk of chunkTextForStream(responseText)) {
          options.onToken(chunk);
        }
        return responseText;
      }
    }
  }
  let round = 0;
  /** Whether the most recent round streamed its own tokens (the loop must not resend them). */
  let lastRoundStreamed = false;
  while (round < MAX_TOOL_ROUNDS) {
    // A Stop between rounds must end the loop rather than start another model
    // call, and it must surface as an error: returning a text reply here would
    // record a cancelled run as a successful one.
    if (options.signal?.aborted) throw new Error('Cancelled.');
    let resultMessage: ToolRoundMessage | undefined;
    try {
      const response = await options.adapter.chatCompleteRound(
        options.modelId,
        messages,
        options.params,
        allTools,
        options.signal,
        // A local adapter relays reasoning and the reply live through this; adapters that cannot
        // stream ignore it and the loop sends the finished text below.
        options.onToken,
      );
      lastRoundStreamed = response.streamed === true;
      resultMessage = response.message;
      if (response.usage) {
        if (response.usage.prompt !== undefined) {
          totals.prompt += response.usage.prompt;
          totals.sawPrompt = true;
        }
        if (response.usage.completion !== undefined) {
          totals.completion += response.usage.completion;
          totals.sawCompletion = true;
        }
      }
    } catch (err) {
      // A cancellation is not a tool failure: it must reach the caller so the run
      // is recorded as cancelled rather than answered with an apology.
      if (options.signal?.aborted) throw err;
      // If the tool round itself fails, gracefully return the error text
      const errorText = `I encountered an error while processing tools: ${err instanceof Error ? err.message : String(err)}. Please try again or rephrase your request.`;
      for (const chunk of chunkTextForStream(errorText)) {
        options.onToken(chunk);
      }
      return errorText;
    }
    // Every round is one model call, including the one that finally answers, so
    // this is a real step count rather than a count of tool calls.
    options.onRound?.(round + 1);
    if (!resultMessage) {
      const errorText = 'The model did not return a response. Please try again.';
      for (const chunk of chunkTextForStream(errorText)) {
        options.onToken(chunk);
      }
      return errorText;
    }
    const toolCalls = resultMessage.toolCalls ?? [];
    if (toolCalls.length === 0) {
      const text = resultMessage.content ?? '';
      if (!lastRoundStreamed) {
        for (const chunk of chunkTextForStream(text)) {
          options.onToken(chunk);
        }
      }
      return text;
    }
    messages.push({
      role: 'assistant',
      content: resultMessage.content ?? '',
      toolCalls,
    });
    for (const call of toolCalls) {
      if (!call.name) continue;
      // The model's own id when it supplies one; otherwise derived from the call's position, so a
      // runtime that omits ids still gives the transcript stable keys.
      const callId = call.id ?? `${call.name}-${round}-${messages.length}`;
      const skillId = toolNameToSkillId.get(call.name);
      const skill = skillId ? allSkillsById.get(skillId) : undefined;
      const workflowId = toolNameToWorkflowId.get(call.name);
      const workflow = workflowId ? allWorkflowsById.get(workflowId) : undefined;
      const craftEntry = toolNameToCraft.get(call.name);
      const mcpEntry = mcp.toolNameToEntry.get(call.name);
      // What would change, before anything does. A read is not asked about; a write is not run until
      // the answer is yes.
      const decision = decideToolCall({
        name: call.name,
        skill,
        isManagementTool: mgmtHandlers.has(call.name),
        isSubagentTool: call.name === SUBAGENT_RUN && Boolean(options.subagentRun),
        runsWorkflow: Boolean(workflow),
        craftTool: craftEntry?.tool,
        mcpTool: mcpEntry?.tool,
      });
      if (decision.requiresApproval) {
        const gate = await askApproval({
          callId,
          name: call.name,
          kind: decision.kind,
          reason: decision.reason,
        });
        if (!gate.approved) {
          // The model is told the truth and the loop continues: a skip is an answer it can work with,
          // not a failure that ends the reply.
          messages.push({
            role: 'tool',
            content: JSON.stringify({ skipped: true, reason: gate.reason ?? 'Not approved.' }),
            name: call.name,
            ...defined('toolCallId', call.id),
          });
          emitTool({ callId, name: call.name, status: 'skipped', ...defined('reason', gate.reason) });
          continue;
        }
      }
      const startedAt = Date.now();
      emitTool({ callId, name: call.name, status: 'started' });
      let toolContent: string;
      let failure: string | undefined;
      try {
        let args: Record<string, unknown> = {};
        try {
          args = call.arguments ? (JSON.parse(call.arguments) as Record<string, unknown>) : {};
        } catch {
          args = {};
        }
        // 1. Check if this is a management tool (agent capabilities)
        const mgmtHandler = mgmtHandlers.get(call.name);
        if (mgmtHandler) {
          const out = await mgmtHandler(args);
          toolContent = typeof out === 'string' ? out : JSON.stringify(out);
        } else if (skillId) {
          // 2. A skill tool
          if (!skill) {
            failure = `Unknown skill tool: ${call.name}`;
            toolContent = JSON.stringify({ error: failure });
          } else {
            // The run is recorded by the invoker, from the measurement of the call
            // itself — the old `runs7d`/`usedBy` bump here was a second, partial
            // counter that the panel could not reconcile with the workflow runner's.
            const out = await invokeSkillForAgentChat(skill, args, options.apiBaseUrl, skillOrigin);
            toolContent = typeof out === 'string' ? out : JSON.stringify(out);
          }
        } else if (workflowId) {
          // 3. A workflow tool
          if (!workflow) {
            failure = `Unknown workflow tool: ${call.name}`;
            toolContent = JSON.stringify({ error: failure });
          } else {
            const out = await invokeWorkflowForAgentChat(workflow, args, options.apiBaseUrl);
            toolContent = typeof out === 'string' ? out : JSON.stringify(out);
          }
        } else if (call.name === SUBAGENT_RUN && options.subagentRun) {
          const target = resolveSubagent(subagents, args.agent);
          if (!target) {
            failure = `Unknown or unavailable subagent: ${String(args.agent ?? '')}`;
            toolContent = JSON.stringify({ error: failure });
          } else {
            const out = await options.subagentRun(target, String(args.task ?? ''));
            toolContent = typeof out === 'string' ? out : JSON.stringify(out);
          }
        } else if (mcpEntry && options.mcpCall) {
          const out = await options.mcpCall(mcpEntry.serverId, mcpEntry.tool.name, args);
          toolContent = JSON.stringify(out);
        } else if (craftEntry && options.craftCall) {
          // 4. A Craft tool. The app, the tool and the arguments are all the app's own vocabulary;
          // this loop only carries them. A failure throws and the catch above turns it into the
          // `{ error }` a model can read.
          const out = await invokeCraftTool(craftEntry, args, options.craftCall);
          toolContent = JSON.stringify(out);
        } else {
          failure = `Unknown tool: ${call.name}`;
          toolContent = JSON.stringify({ error: failure });
        }
      } catch (err) {
        failure = err instanceof Error ? err.message : String(err);
        toolContent = JSON.stringify({ error: failure });
      }
      messages.push({
        role: 'tool',
        content: toolContent,
        name: call.name,
        ...defined('toolCallId', call.id),
      });
      emitTool({
        callId,
        name: call.name,
        status: failure ? 'failed' : 'completed',
        durationMs: Date.now() - startedAt,
        ...defined('error', failure),
      });
    }
    round++;
  }
  // If we exhausted all rounds but still have partial conversation, return the last assistant text
  //
  // `||`, not `??`: every tool round pushes an assistant message, and its content is
  // `''` when the model only called tools. With `??` the fallback below could never
  // fire, so a model that looped for eight rounds without producing text left the
  // user with an empty reply instead of the explanation that was written for it.
  const lastText =
    messages
      .filter(
        (m): m is { role: 'assistant'; content: string } => m.role === 'assistant' && typeof m.content === 'string',
      )
      .pop()?.content ||
    'I exceeded the maximum number of tool call rounds. Please try breaking your request into smaller steps.';
  // â”€â”€ Final DB-verified check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const skillsAfter = new Set(skillRepository.list().map((s) => `${s.id}:${s.name}`));
  const skillsChanged =
    skillsSnapshot.size !== skillsAfter.size || !Array.from(skillsSnapshot).every((key) => skillsAfter.has(key));
  if (
    /\b(creat(ed|e)|delet(e|ed)|remov(e|ed)|updat(e|ed))\b/i.test(lastText) &&
    /\b(skill|skills)\b/i.test(lastText) &&
    !skillsChanged
  ) {
    const correctedText =
      'I was unable to complete that management operation. The skill database was not modified. Please check that the skill name is correct and try again, or use the Skills panel in the UI to manage skills directly.';
    for (const chunk of chunkTextForStream(correctedText)) {
      options.onToken(chunk);
    }
    return correctedText;
  }
  for (const chunk of chunkTextForStream(lastText)) {
    if (lastRoundStreamed) break;
    options.onToken(chunk);
  }
  return lastText;
}
