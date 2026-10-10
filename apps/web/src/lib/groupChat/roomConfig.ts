import type { GroupChatAgentInfo, GroupChatMode, GroupChatRoom, GroupChatServerRequest } from '@lofiaistudio/shared';
import { DEFAULT_MAX_ROUNDS, DEFAULT_MAX_TURNS, clampMaxRounds, clampMaxTurns } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';

/**
 * Pure Judge & Jury / round-robin room configuration helpers.
 *
 * Shared by the store (persistence + request building) and the panel (create /
 * settings dialogs) so validation and payloads have exactly one definition.
 */

export interface GroupChatRoomConfig {
  mode?: GroupChatMode;
  judgeAgentId?: string;
  juryAgentIds?: string[];
  maxRounds?: number;
  maxTurns?: number;
}

/** Resolved (never-undefined) room configuration. */
export interface ResolvedRoomConfig {
  mode: GroupChatMode;
  judgeAgentId: string | null;
  juryAgentIds: string[];
  maxRounds: number;
  maxTurns: number;
}

type RoomConfigSource = Pick<
  GroupChatRoom,
  'agentIds' | 'mode' | 'judgeAgentId' | 'juryAgentIds' | 'maxRounds' | 'maxTurns'
>;

/**
 * Normalizes a room's raw config: legacy rooms (no `mode`) become round-robin,
 * budgets are clamped, and the jury is guaranteed to be a subset of the roster
 * that excludes the Judge.
 */
export function resolveRoomConfig(room: RoomConfigSource): ResolvedRoomConfig {
  const mode: GroupChatMode = room.mode === 'judge-jury' ? 'judge-jury' : 'round-robin';
  const judgeAgentId =
    mode === 'judge-jury' && room.judgeAgentId && room.agentIds.includes(room.judgeAgentId) ? room.judgeAgentId : null;

  const juryAgentIds = (room.juryAgentIds ?? []).filter((id) => id !== judgeAgentId && room.agentIds.includes(id));

  return {
    mode,
    judgeAgentId,
    juryAgentIds,
    maxRounds: clampMaxRounds(room.maxRounds),
    maxTurns: clampMaxTurns(room.maxTurns),
  };
}

export function defaultRoomLimits(): { maxRounds: number; maxTurns: number } {
  return { maxRounds: DEFAULT_MAX_ROUNDS, maxTurns: DEFAULT_MAX_TURNS };
}

/** Adds/removes an id from a selection list (checkbox-style toggling). */
export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((existing) => existing !== id) : [...ids, id];
}

export interface RoomDraft {
  name: string;
  description: string;
  mode: GroupChatMode;
  /** Round-robin roster. Ignored in judge-jury mode (derived from judge+jury). */
  agentIds: string[];
  judgeAgentId: string | null;
  juryAgentIds: string[];
  maxRounds: number;
  maxTurns: number;
}

/** The room roster implied by a draft (Judge included in judge-jury mode). */
export function rosterForDraft(draft: RoomDraft): string[] {
  if (draft.mode !== 'judge-jury') return [...draft.agentIds];
  if (!draft.judgeAgentId) return [...draft.juryAgentIds];
  return [draft.judgeAgentId, ...draft.juryAgentIds.filter((id) => id !== draft.judgeAgentId)];
}

/** The persisted room config implied by a draft. */
export function configForDraft(draft: RoomDraft): GroupChatRoomConfig {
  if (draft.mode !== 'judge-jury') return { mode: 'round-robin' };
  return {
    mode: 'judge-jury',
    ...defined('judgeAgentId', draft.judgeAgentId ?? undefined),
    juryAgentIds: draft.juryAgentIds.filter((id) => id !== draft.judgeAgentId),
    maxRounds: clampMaxRounds(draft.maxRounds),
    maxTurns: clampMaxTurns(draft.maxTurns),
  };
}

/** `null` when the draft is valid, otherwise a user-facing reason. */
export function validateRoomDraft(draft: RoomDraft): string | null {
  if (!draft.name.trim()) return 'Room name is required.';

  if (draft.mode !== 'judge-jury') {
    return draft.agentIds.length >= 1 ? null : 'Select at least one agent.';
  }

  if (!draft.judgeAgentId) return 'Select a Judge agent.';
  const jury = draft.juryAgentIds.filter((id) => id !== draft.judgeAgentId);
  if (jury.length === 0) return 'Select at least one jury agent.';
  return null;
}

/**
 * Builds the `/ws` `group_chat` payload for a room. Single source of truth for
 * both modes so the panel never assembles fields by hand.
 */
export function buildOrchestrationRequest(
  room: GroupChatRoom,
  agents: GroupChatAgentInfo[],
  roundRobinRounds: number,
): GroupChatServerRequest['payload'] {
  const config = resolveRoomConfig(room);
  const turnOrder = room.turnOrder?.length ? room.turnOrder : room.agentIds;
  const base = {
    roomId: room.id,
    messages: room.messages,
    agents,
    systemPrompt: room.systemPrompt,
  };

  if (config.mode !== 'judge-jury' || !config.judgeAgentId || config.juryAgentIds.length === 0) {
    return { ...base, mode: 'round-robin', agentOrder: turnOrder, rounds: roundRobinRounds };
  }

  return {
    ...base,
    mode: 'judge-jury',
    // The jury order doubles as the Judge's fallback roster order.
    agentOrder: config.juryAgentIds,
    judgeAgentId: config.judgeAgentId,
    juryAgentIds: config.juryAgentIds,
    maxRounds: config.maxRounds,
    maxTurns: config.maxTurns,
  };
}

export interface TurnProgressInput {
  mode: GroupChatMode;
  round: number;
  totalRounds: number;
  turnIndex: number;
  totalAgents: number;
  /** Judge & Jury only. */
  maxTurns?: number;
  /** Judge & Jury only: who the Judge called. */
  decidedAgentName?: string | null;
  /** Judge & Jury only: the Judge's one-line reason. */
  decisionReason?: string;
}

/** Human-readable progress line shown under the speaking-agent banner. */
export function buildTurnProgressText(info: TurnProgressInput): string {
  if (info.mode === 'judge-jury') {
    const parts = [`Round ${info.round}/${info.totalRounds}`];
    if (info.maxTurns) parts.push(`Turn ${info.turnIndex + 1}/${info.maxTurns}`);
    if (info.decidedAgentName) parts.push(`Judge → ${info.decidedAgentName}`);
    const summary = parts.join(' • ');
    return info.decisionReason ? `${summary}: ${info.decisionReason}` : summary;
  }

  return `Round ${info.round} of ${info.totalRounds} • ${info.turnIndex + 1} of ${info.totalAgents}`;
}
