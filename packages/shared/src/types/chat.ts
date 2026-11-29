// ============================================
// Chat Types
// ============================================

import type { TextGenerationParams } from './params.js';

export interface ToolCallInfo extends Record<string, unknown> {
  id?: string;
  name: string;
  arguments?: Record<string, unknown>;
  result?: string;
  status?: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  durationMs?: number;
}

/**
 * One tool call's lifecycle, as the chat stream reports it.
 *
 * The server sends a `tool_call` frame when a call starts and a `tool_result` frame when it finishes;
 * both arrive as this shape. It carries **no arguments** — a skill input can be a mailbox body, and
 * these are persisted onto the message so a transcript can say which tools ran without storing what
 * they were fed.
 */
export interface ChatToolEvent {
  /** Stable per call across the two frames, so the result can find its row. */
  callId: string;
  name: string;
  /** `skipped` means the policy held the call and no human let it run. */
  status: 'started' | 'completed' | 'failed' | 'skipped';
  /** Measured by the runner; absent on the `started` frame. */
  durationMs?: number;
  error?: string;
  /** Why a call did not run. Only ever set on `skipped`. */
  reason?: string;
}

/**
 * A call the Studio is holding until a human decides.
 *
 * Mirrors the server's `AgentApprovalRequest`: the tool, its family and one sentence about what it would
 * change. It carries no arguments, so approving is never "approve this much text" — it is "allow this
 * action", which is the only thing a person can actually judge.
 */
export interface ChatApprovalRequest {
  requestId: string;
  callId: string;
  name: string;
  kind: 'skill' | 'workflow' | 'studio' | 'craft' | 'mcp';
  reason: string;
}

/** An image the user attached for one turn. Sent transiently; never stored on the message. */
export interface ChatImageAttachment {
  name: string;
  /** A base64 data URL (`data:image/png;base64,…`). */
  dataUrl: string;
}

/**
 * A project/Storage file the user pointed Chat at **without attaching it**.
 *
 * The server resolves the path inside the named source and reads the file for that turn; the
 * reference itself is stored on the message so the transcript can say what was read.
 */
export interface ChatFileReference {
  sourceId: string;
  /** Path relative to the source root, `/`-separated. */
  relativePath: string;
  name: string;
}

export interface ChatMemoryConfig {
  enabled: boolean;
  /**
   * How much prior conversation is sent.
   *
   * `first`/`last`/`first-last` are the explicit "only this message" modes; the current user
   * turn is always appended, so none of them can hide what the user just asked.
   */
  mode: 'none' | 'window' | 'summary' | 'hybrid' | 'first' | 'last' | 'first-last';
  windowSize: number;
  summaryFrequency: number;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  timestamp: Date;
  reactions?: Record<string, string[]>;
  /** Free-form labels on a message, used by the Chat Tags tab. */
  tags?: string[];
  /** Files the prompt referenced by path; the server read them for that turn. */
  references?: ChatFileReference[];
  toolCalls?: ToolCallInfo[];
  replyToId?: string | null;
  edited?: boolean;
  agentId?: string;
  agentName?: string;
  agentColor?: string;
  agentAvatarUrl?: string;
}

export interface ChatSession {
  id: string;
  name: string;
  modelId: string;
  systemPrompt?: string;
  parameters?: TextGenerationParams;
  memory?: ChatMemoryConfig;
  folderId?: string;
  /**
   * The project the conversation belongs to, stamped when it is created.
   *
   * A session is a real record (the assistant dock's thread is one too), so it is scopeable like any
   * other: History lists this project's conversations, and "Continue in Chat" keeps the one it was
   * opened with.
   */
  projectId?: string;
  pinnedMessageIds?: string[];
  tags?: string[];
  branchParentId?: string;
  branchRootId?: string;
  summary?: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatFolder {
  id: string;
  name: string;
  color?: string;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
}

// ============================================
// Group Chat Types
// ============================================

export interface GroupChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  timestamp: Date;
  roomId?: string;
  agentId?: string;
  agentName?: string;
  agentColor?: string;
  agentAvatarUrl?: string;
  reactions?: Record<string, string[]>;
  replyToId?: string | null;
}

/**
 * How a room decides who speaks next.
 *
 * - `round-robin` (default / legacy): every agent in `turnOrder` speaks once
 *   per round, in order.
 * - `judge-jury`: a Judge agent orchestrates a Jury — it picks who speaks,
 *   what they should do, how many cycles to run, and when to stop.
 */
export type GroupChatMode = 'round-robin' | 'judge-jury';

export interface GroupChatRoom {
  id: string;
  name: string;
  description: string;
  /** Canonical roster. In `judge-jury` mode this includes the Judge. */
  agentIds: string[];
  /** Absent on rooms persisted before Judge & Jury shipped → round-robin. */
  mode?: GroupChatMode;
  /** Judge & Jury: the orchestrating agent (must be in `agentIds`). */
  judgeAgentId?: string;
  /** Judge & Jury: the subset of `agentIds` the Judge may call. */
  juryAgentIds?: string[];
  /** Judge & Jury: max review cycles (decision rounds). */
  maxRounds?: number;
  /** Judge & Jury: hard cap on total agent messages (judge + jury). */
  maxTurns?: number;
  turnOrder?: string[];
  messages: GroupChatMessage[];
  createdAt: Date;
  updatedAt: Date;
  systemPrompt: string;
}

export interface GroupChatAgentInfo {
  id: string;
  name: string;
  role: string;
  model: string;
  systemPrompt?: string;
  project?: string;
  avatar: string;
  avatarImageUrl?: string;
  colorA: string;
  colorB: string;
  skillIds: string[];
  workflowIds: string[];
  capabilities: AgentCapabilities;
}

export interface GroupChatServerRequest {
  payload: {
    roomId: string;
    /** Absent means legacy round-robin. */
    mode?: GroupChatMode;
    messages: GroupChatMessage[];
    agents: GroupChatAgentInfo[];
    /** Round-robin turn order — also the jury fallback order in judge-jury. */
    agentOrder: string[];
    /** Judge & Jury: the orchestrating agent. */
    judgeAgentId?: string;
    /** Judge & Jury: agents the Judge may call. */
    juryAgentIds?: string[];
    /** Round-robin: rounds each agent speaks. */
    rounds?: number;
    /** Judge & Jury: max review cycles. */
    maxRounds?: number;
    /** Judge & Jury: hard cap on total agent messages (judge + jury). */
    maxTurns?: number;
    systemPrompt: string;
  };
}

/** `group_judge_decision` event: the Judge picked the next speaker (or stopped). */
export interface GroupJudgeDecisionInfo {
  roomId: string;
  /** Review cycle the decision was made in. */
  round: number;
  /** Total agent messages consumed before this decision. */
  turnIndex: number;
  action: 'speak' | 'stop';
  decidedAgentId: string | null;
  decidedAgentName: string | null;
  reason: string;
}

// Import needed for GroupChatAgentInfo
import type { AgentCapabilities } from './agents.js';
