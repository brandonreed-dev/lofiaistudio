// ============================================
// Agent Types
// ============================================

import type { AgentRunStatus } from './agentRuns.js';
import type { ProjectScope } from '../projects.js';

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
  /**
   * The context window (tokens) this agent's runs open on local engines that allocate one — the
   * bundled llama-cpp engine, Ollama. `null`/absent means "the chat's own context length or the
   * engine default". The server clamps the value to the model's declared `<arch>.context_length`.
   * This is what lets a tool-heavy agent like JAYNE keep a 32k window while a lightweight one
   * stays at 8k.
   */
  contextLength?: number | null;
  /**
   * The legacy project label — a **name** on seeded rows (`'Internal'`) and on anything the
   * quick-create drawer wrote.
   *
   * Kept because rows carry it and the group-chat payload sends it; the scope filter reads
   * `projectId` first and only falls back to this (see `resolveProjectId` in `projects.ts`).
   */
  project: string;
  /** The `projects` row this agent belongs to. Written by every create/import from v0.3 on. */
  projectId?: string;
  /** `global` = usable from every project. Absent means project-bound (the default). */
  scope?: ProjectScope;
  avatar: string;
  avatarImageUrl?: string;
  colorA: string;
  colorB: string;
  skillIds: string[];
  workflowIds: string[];
  /**
   * ArtCraft apps this agent may call.
   *
   * Absent means "not configured" and keeps the legacy behaviour (every ready app); an empty
   * array means the agent was deliberately given none. The runner intersects this with the apps
   * that are enabled and currently connected.
   */
  craftAppIds?: string[];
  /**
   * Configured stdio MCP servers this agent may call.
   *
   * Absent means "not configured" and keeps the legacy behaviour (every enabled server); an empty
   * array means the agent was deliberately given none. The runner intersects this with the servers
   * that are enabled and currently connectable.
   */
  mcpServerIds?: string[];
  /** Other agents this one may delegate a scoped task to. Empty means no delegation. */
  subagentIds?: string[];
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
