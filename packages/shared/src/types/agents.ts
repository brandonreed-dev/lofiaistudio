// ============================================
// Agent Types
// ============================================

import type { AgentRunStatus } from './agentRuns.js';

export type AgentStatus = 'active' | 'idle' | 'busy' | 'disabled';

export interface AgentCapabilities {
  skillRead: boolean;
  skillCreate: boolean;
  skillUpdate: boolean;
  skillDelete: boolean;
  projectRead: boolean;
  projectWrite: boolean;
}

export interface Agent {
  id: string;
  name: string;
  role: string;
  model: string;
  systemPrompt: string;
  status: AgentStatus;
  project: string;
  avatar: string;
  avatarImageUrl?: string;
  colorA: string;
  colorB: string;
  skillIds: string[];
  workflowIds: string[];
  runCount: number;
  capabilities: AgentCapabilities;
  ttsModel?: string;
  sttModel?: string;
  voiceModel?: string;
  greeting?: string;
  /**
   * The newest recorded run (`agentRuns`), stamped by the recorder.
   *
   * Additive and optional: rows written before agent runs existed simply have no
   * value, and the panel falls back to `updatedAt` rather than showing "never".
   * Deliberately a *stamp* rather than a counter — `runCount` above is a stored
   * number nothing ever maintained, and the run collection is the single source
   * of truth for how much work an agent has actually done.
   */
  lastRunAt?: string;
  lastRunStatus?: AgentRunStatus;
  createdAt: string;
  updatedAt: string;
}
