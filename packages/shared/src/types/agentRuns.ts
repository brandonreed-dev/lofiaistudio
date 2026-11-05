// ============================================
// Agent Run Types
// ============================================

import type { GenerationTokenUsage } from './usage.js';

/**
 * What woke the agent up.
 *
 * Recorded rather than inferred, because the same agent does the same work from
 * four different surfaces and a figure like "N tasks in the last 7 days" is only
 * meaningful if you can say where they came from.
 */
/**
 * What asked the agent to work.
 *
 * `'workflow'` exists because an `agent.ref` node can — see `docs/context/workflows.md`. The panel's
 * run list shows this field, so a run that a graph started must not claim a person pressed a button.
 */
export type AgentRunTrigger = 'chat' | 'channel' | 'room' | 'schedule' | 'manual' | 'workflow';

/**
 * How a run ended.
 *
 * `cancelled` is deliberately separate from `failed`: a user pressing Stop is not
 * a fault, and it must not be counted as one in a success rate. It is still
 * counted in the total, so cancelling a run can never improve a metric.
 */
export type AgentRunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

/**
 * One recorded piece of agent work.
 *
 * This is the `agentRuns` collection: the measurement behind the Agents panel's
 * figures (and the Dashboard's agent task card). It exists because
 * `Agent.runCount` was never maintained anywhere, so every "tasks completed /
 * success rate / average time / tokens" figure in the Agents design had no source
 * at all.
 *
 * Modelled on `UsageEvent` — same timing rule, same "reported counts only" rule —
 * because the two answer the same kind of question about different subjects:
 * usage measures a *generation request*, a run measures *an agent doing work*,
 * which may be several model rounds plus tool calls.
 */
export interface AgentRun {
  id: string;
  agentId: string;
  /**
   * What the agent was asked to do: the user's message, the inbound channel text,
   * the schedule's task name. Shown in the panel's run list, so it is stored as
   * written rather than reconstructed.
   */
  label: string;
  trigger: AgentRunTrigger;
  status: AgentRunStatus;
  modelId: string;
  /** Runtime or provider id that served the run, when known. */
  runtime?: string;
  /**
   * Whether the tool loop actually ran.
   *
   * Agent tool calling is Ollama-only in this build, so an agent whose model lives
   * on llama.cpp or a cloud provider runs *without* its skills and workflows. The
   * panel says so instead of implying the tools were available.
   */
  toolsEnabled?: boolean;
  /** Chat session the run belongs to (`trigger: 'chat'`). */
  sessionId?: string;
  /** Channel the run answered on (`trigger: 'channel'`). */
  channelId?: string;
  /** Group-chat room the turn happened in (`trigger: 'room'`). */
  roomId?: string;
  /** Cron schedule that fired the run (`trigger: 'schedule'`). */
  scheduleId?: string;
  /** Workflow whose `agent.ref` node started the run (`trigger: 'workflow'`). */
  workflowId?: string;
  /** The workflow run the node belonged to, so the two records point at each other. */
  workflowRunId?: string;
  /** The node inside that graph, matching how a skill run records its origin. */
  nodeId?: string;
  startedAt: string;
  completedAt?: string;
  /** Measured wall-clock time, exactly like `UsageEvent.durationMs`. */
  durationMs?: number;
  /**
   * Model rounds completed.
   *
   * A real step count for a tool-loop run (each round is one model call), and
   * absent for a single-shot run — which is why the panel shows progress only
   * where it exists rather than inventing a percentage.
   */
  rounds?: number;
  /** Summed over every model round. Absent means "not reported", never zero. */
  tokens?: GenerationTokenUsage;
  /** Why it failed, or why it was cancelled. */
  error?: string;
  /**
   * The project the run belongs to, resolved from the agent (or the surface that started it).
   *
   * Optional because a run recorded before project scoping has none, and because an agent created
   * without a project resolves to Internal at read time rather than being rewritten here.
   */
  projectId?: string;
}
