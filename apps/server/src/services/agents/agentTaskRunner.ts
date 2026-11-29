import type { Agent, AgentRun, GenerationTokenUsage, TextGenerationParams } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { asChatCapable, asToolCapable } from '../../adapters/base.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../../agentChatTools.js';
import type { CraftToolAccess } from '../../agentTools/craftTools.js';
import { craftReadOnlyAccess } from '../craft/index.js';
import { agentServerReport, callTool as callMcpTool, readOnlyMcpServers } from '../mcp/mcpHost.js';
import { selfOrigin } from '../selfOrigin.js';
import { measureAgentRun } from './agentRunRecorder.js';

/**
 * One agent task, run to completion.
 *
 * This is what makes the Agents panel's ▶ Run a real thing rather than a status
 * flip, and what lets a cron schedule with an `agentId` actually run that agent.
 * It resolves the agent's own model and system prompt, gives it the skills and
 * workflows it is allowed to use, and records one `AgentRun` for the attempt —
 * completed, failed or cancelled.
 *
 * Deliberately the *same* resolution the channel runner uses (registry → adapter
 * narrowed to chat-capable), so an agent answers the same way wherever it is
 * asked, and a model that is not connected fails with the same sentence.
 */

export interface AgentTaskDeps {
  adapterRegistry: AdapterRegistry;
  /** Base URL the tool executors call back into; defaults to this server. */
  apiBaseUrl?: string;
  /**
   * Craft tools for this run.
   *
   * Absent means the registry's own answer, narrowed to **reading** tools: a task has no approver, so
   * a writing Craft tool is never offered (the loop would skip it, but a model should not be asked a
   * question nobody can answer). Injectable so a test can drive the loop without the singleton.
   */
  craft?: CraftToolAccess | undefined;
}

export interface AgentTaskRequest {
  agent: Agent;
  /** What to ask it — the panel's prompt, or a schedule's task name. */
  prompt: string;
  trigger: 'manual' | 'schedule' | 'workflow';
  scheduleId?: string;
  /** Provenance when a workflow node asked, mirroring `SkillRun`'s origin fields. */
  workflowId?: string;
  workflowRunId?: string;
  nodeId?: string;
}

export interface AgentTaskResult {
  run: AgentRun;
  reply: string;
  /**
   * Whether the agent's tools were actually available.
   *
   * `asToolCapable` is the same capability probe the chat path uses: a runtime that can answer a
   * tool round gets one, and a runtime that cannot answers without its skills and integrations. The
   * caller reports that rather than implying the tools ran.
   */
  toolsEnabled: boolean;
}

/** Sampling for an agent task. Matches the channel runner so behaviour does not drift. */
const TASK_PARAMS = { temperature: 0.7, maxTokens: 1024 } as const;

export async function runAgentTask(deps: AgentTaskDeps, request: AgentTaskRequest): Promise<AgentTaskResult> {
  const { agent, prompt } = request;
  if (!agent.model) {
    throw new Error(`Agent ${agent.name} has no model. Set one before running it.`);
  }

  const match = await deps.adapterRegistry.findModel(agent.model);
  const adapter = match ? asChatCapable(match.adapter) : undefined;
  if (!match || !adapter) {
    throw new Error(`No connected text model '${agent.model}' to run ${agent.name} with.`);
  }

  const skills = loadEnabledAgentSkills(agent.id);
  const workflows = loadEnabledAgentWorkflows(agent.id);
  // A task resolves its own model, so it uses the same capability probe as a chat turn: a runtime
  // that can answer a tool round gets one, whatever its type. It used to ask only for Ollama, which
  // meant an agent on llama.cpp or a cloud provider could never use its tools on a schedule.
  const toolAdapter = asToolCapable(match.adapter);
  const connected = match.adapter.isConnected?.() ?? true;
  // A task has **no approver**, so Craft contributes reading tools only — and it can be the only
  // reason this run has a tool loop at all. The agent's own grant is applied here: an agent that was
  // deliberately given no apps must not receive every ready app's read tools on a schedule.
  const craft = deps.craft ?? craftReadOnlyAccess(agent.craftAppIds);
  // MCP follows the same rule: the agent's grant, then only the tools that declare themselves reads.
  const mcpReport = await agentServerReport(agent.mcpServerIds);
  const mcpServers = readOnlyMcpServers(mcpReport.servers);
  const mcpCall = mcpServers.length > 0 ? callMcpTool : undefined;
  const toolsEnabled = Boolean(
    toolAdapter &&
    connected &&
    (skills.length > 0 ||
      workflows.length > 0 ||
      Boolean(craft) ||
      mcpServers.length > 0 ||
      agent.capabilities?.skillRead ||
      agent.capabilities?.skillCreate ||
      agent.capabilities?.skillUpdate ||
      agent.capabilities?.skillDelete),
  );

  const systemPrompt = agent.systemPrompt?.trim();
  const messages = [
    ...(systemPrompt
      ? [{ id: 'agent-system', role: 'system' as const, content: systemPrompt, timestamp: new Date() }]
      : []),
    { id: 'agent-task', role: 'user' as const, content: prompt, timestamp: new Date() },
  ];

  let reported: GenerationTokenUsage | undefined;
  let rounds: number | undefined;
  let recorded: AgentRun | undefined;

  const reply = await measureAgentRun(
    {
      agentId: agent.id,
      label: prompt,
      trigger: request.trigger,
      modelId: match.model.id,
      runtime: match.model.runtime,
      toolsEnabled,
      ...defined('scheduleId', request.scheduleId),
      ...defined('workflowId', request.workflowId),
      ...defined('workflowRunId', request.workflowRunId),
      ...defined('nodeId', request.nodeId),
      // The run row is closed from this same measurement, so it reports one
      // duration and one token count rather than a second clock.
      onRecord: (run) => {
        recorded = run;
      },
      // The tool loop's round count and the summed token counts are known only after
      // the work runs, so they are selected from the closure rather than from a result.
      rounds: () => rounds,
      tokens: () => reported,
    },
    (signal) =>
      toolsEnabled && toolAdapter
        ? runAgentToolChat({
            adapter: toolAdapter,
            modelId: match.model.id,
            baseMessages: messages.map((message) => ({ role: message.role, content: message.content })),
            params: { ...TASK_PARAMS } satisfies TextGenerationParams,
            skills,
            workflows,
            agent,
            apiBaseUrl: deps.apiBaseUrl ?? selfOrigin(),
            // Reading tools only: nobody can approve a write on this surface.
            ...(craft ? { craftApps: craft.apps, craftCall: craft.call } : {}),
            ...(mcpCall ? { mcpServers, mcpCall } : {}),
            onToken: () => {
              // A one-shot task has no stream to feed; the reply is returned whole.
            },
            onUsage: (usage) => {
              reported = usage;
            },
            signal,
            onRound: (completed) => {
              rounds = completed;
            },
          })
        : adapter.chat(
            match.model.id,
            messages,
            { ...TASK_PARAMS },
            undefined,
            (usage) => {
              reported = usage;
            },
            signal,
          ),
  );

  return {
    run: recorded ?? {
      id: 'unknown',
      agentId: agent.id,
      label: prompt,
      trigger: request.trigger,
      status: 'completed',
      modelId: match.model.id,
      startedAt: new Date().toISOString(),
    },
    reply: reply.trim() || '(the model returned an empty reply)',
    toolsEnabled,
  };
}
