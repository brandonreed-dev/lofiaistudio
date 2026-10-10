// ============================================
// Chat Types
// ============================================

import type { TextGenerationParams } from './params.js';

export interface ToolCallInfo extends Record<string, unknown> {
  id?: string;
  name: string;
  arguments?: Record<string, unknown>;
  result?: string;
  status?: 'pending' | 'running' | 'completed' | 'failed';
  durationMs?: number;
}

export interface ChatMemoryConfig {
  enabled: boolean;
  mode: 'none' | 'window' | 'summary' | 'hybrid';
  windowSize: number;
  summaryFrequency: number;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  timestamp: Date;
  reactions?: Record<string, string[]>;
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
