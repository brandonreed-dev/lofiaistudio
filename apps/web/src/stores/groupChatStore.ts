import { create } from 'zustand';
import type { GroupChatMode, GroupChatMessage, GroupChatRoom, Patch } from '@lofiaistudio/shared';
import { applyPatch, clampMaxRounds, clampMaxTurns } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { resolveRoomConfig, type GroupChatRoomConfig } from '@/lib/groupChat/roomConfig';
import { STORAGE_KEYS } from './shared/storageKeys';
import {
  createMultiStreamingSlice,
  addReactionToMessages,
  removeReactionFromMessages,
  type MultiStreamingSlice,
} from './shared';

/** Last Judge decision surfaced in the progress bar (no chat bubble). */
export interface JudgeDecisionSummary {
  agentId: string | null;
  agentName: string | null;
  reason: string;
}

interface GroupChatState extends MultiStreamingSlice {
  rooms: Record<string, GroupChatRoom>;
  currentRoomId: string | null;
  isGenerating: boolean;

  conversationRounds: number;
  setConversationRounds: (rounds: number) => void;
  currentSpeakingAgentId: string | null;
  currentRound: number;
  totalRounds: number;
  turnProgress: string;
  lastJudgeDecision: JudgeDecisionSummary | null;

  createRoom: (name: string, description: string, agentIds: string[], config?: GroupChatRoomConfig) => string;
  deleteRoom: (roomId: string) => void;
  setCurrentRoom: (roomId: string | null) => void;
  addAgentToRoom: (roomId: string, agentId: string) => void;
  removeAgentFromRoom: (roomId: string, agentId: string) => void;
  setRoomMode: (roomId: string, mode: GroupChatMode) => void;
  setRoomJudge: (roomId: string, judgeAgentId: string | null) => void;
  setRoomJury: (roomId: string, juryAgentIds: string[]) => void;
  setRoomLimits: (roomId: string, limits: { maxRounds: number; maxTurns: number }) => void;
  addMessage: (roomId: string, message: GroupChatMessage) => void;
  setMessageContent: (roomId: string, messageId: string, content: string) => void;
  removeMessage: (roomId: string, messageId: string) => void;
  removeEmptyAssistantMessages: (roomId: string) => void;
  setIsGenerating: (generating: boolean) => void;
  addReaction: (roomId: string, messageId: string, emoji: string) => void;
  removeReaction: (roomId: string, messageId: string, emoji: string) => void;

  hydrateRooms: () => void;

  setCurrentSpeakingAgent: (agentId: string | null) => void;
  setCurrentRound: (round: number) => void;
  setTotalRounds: (total: number) => void;
  setTurnProgress: (progress: string) => void;
  setJudgeDecision: (decision: JudgeDecisionSummary | null) => void;
  updateRoomFromServer: (roomId: string, finalMessages: GroupChatMessage[]) => void;
}

const ORCHESTRATOR_DEFAULTS = {
  conversationRounds: 1,
  currentSpeakingAgentId: null as string | null,
  currentRound: 0,
  totalRounds: 0,
  turnProgress: '',
  lastJudgeDecision: null as JudgeDecisionSummary | null,
};

const ROOMS_STORAGE_KEY = STORAGE_KEYS.groupChat.rooms;

/**
 * Rooms carry `Date` fields that JSON round-trips as strings — revive them, and
 * normalize the mode/config so rooms persisted before Judge & Jury shipped read
 * back as round-robin with clamped budgets.
 */
function reviveRoom(room: GroupChatRoom): GroupChatRoom {
  const config = resolveRoomConfig(room);
  const revived: GroupChatRoom = {
    ...room,
    mode: config.mode,
    createdAt: new Date(room.createdAt),
    updatedAt: new Date(room.updatedAt),
    messages: room.messages.map((message) => ({
      ...message,
      timestamp: new Date(message.timestamp),
    })),
  };

  // A round-robin room has no judge, jury or budgets: drop those keys rather than
  // leaving whatever was persisted behind. `exactOptionalPropertyTypes` rules out
  // assigning `undefined` to clear them, so removal is the way to express it.
  if (config.mode === 'judge-jury') {
    if (config.judgeAgentId) revived.judgeAgentId = config.judgeAgentId;
    revived.juryAgentIds = config.juryAgentIds;
    revived.maxRounds = config.maxRounds;
    revived.maxTurns = config.maxTurns;
  } else {
    delete revived.judgeAgentId;
    delete revived.juryAgentIds;
    delete revived.maxRounds;
    delete revived.maxTurns;
  }

  return revived;
}

function persistRooms(rooms: Record<string, GroupChatRoom>): void {
  writeJsonStorage(ROOMS_STORAGE_KEY, rooms);
}

/** Applies a patch + `updatedAt` bump to one room and persists the result. */
function withRoomPatch(
  state: GroupChatState,
  roomId: string,
  patch: Patch<GroupChatRoom>,
): { rooms: Record<string, GroupChatRoom> } | GroupChatState {
  const room = state.rooms[roomId];
  if (!room) return state;
  const updated: GroupChatRoom = applyPatch(room, { ...patch, updatedAt: new Date() });
  persistRooms({ ...state.rooms, [roomId]: updated });
  return { rooms: { ...state.rooms, [roomId]: updated } };
}

export const useGroupChatStore = create<GroupChatState>((set, get, api) => ({
  rooms: {},
  currentRoomId: null,
  isGenerating: false,

  // Per-agent streaming state via shared slice
  ...createMultiStreamingSlice<GroupChatState>()(set, get, api),

  ...ORCHESTRATOR_DEFAULTS,

  setConversationRounds: (rounds) => set({ conversationRounds: Math.max(1, Math.min(rounds, 10)) }),

  setCurrentSpeakingAgent: (agentId) => set({ currentSpeakingAgentId: agentId }),

  setCurrentRound: (round) => set({ currentRound: round }),

  setTotalRounds: (total) => set({ totalRounds: total }),

  setTurnProgress: (progress) => set({ turnProgress: progress }),

  setJudgeDecision: (decision) => set({ lastJudgeDecision: decision }),

  setRoomMode: (roomId, mode) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      if (mode !== 'judge-jury') return withRoomPatch(state, roomId, { mode });

      // Switching into Judge & Jury: keep an existing judge/jury when they are
      // still valid, otherwise seed the jury with the whole roster so the room is
      // always runnable straight away.
      const judgeAgentId =
        room.judgeAgentId && room.agentIds.includes(room.judgeAgentId) ? room.judgeAgentId : undefined;
      const juryAgentIds = (room.juryAgentIds?.length ? room.juryAgentIds : room.agentIds).filter(
        (id) => id !== judgeAgentId,
      );
      return withRoomPatch(state, roomId, {
        mode,
        // Explicit `undefined` for the same reason as `setRoomJudge`: a judge that
        // has left the roster has to be cleared, not merely left untouched. Left
        // behind, it would silently become the judge again if the agent were
        // re-added later.
        judgeAgentId,
        juryAgentIds,
        maxRounds: clampMaxRounds(room.maxRounds),
        maxTurns: clampMaxTurns(room.maxTurns),
      });
    }),

  setRoomJudge: (roomId, judgeAgentId) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      // The Judge must be part of the roster so it can be resolved server-side.
      const agentIds =
        judgeAgentId && !room.agentIds.includes(judgeAgentId) ? [...room.agentIds, judgeAgentId] : room.agentIds;
      return withRoomPatch(state, roomId, {
        agentIds,
        // Passed through as an explicit `undefined` rather than via `defined`.
        // `applyPatch` deletes a key set to `undefined`, which is the only way to
        // clear the judge when it is deselected; `defined` would drop the key
        // instead and leave the previous judge in place.
        judgeAgentId: judgeAgentId ?? undefined,
        juryAgentIds: (room.juryAgentIds ?? []).filter((id) => id !== judgeAgentId),
      });
    }),

  setRoomJury: (roomId, juryAgentIds) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const juryAgentIds2 = juryAgentIds.filter((id) => id !== room.judgeAgentId);
      const agentIds = [...room.agentIds];
      for (const id of juryAgentIds2) {
        if (!agentIds.includes(id)) agentIds.push(id);
      }
      return withRoomPatch(state, roomId, { agentIds, juryAgentIds: juryAgentIds2 });
    }),

  setRoomLimits: (roomId, limits) =>
    set((state) =>
      withRoomPatch(state, roomId, {
        maxRounds: clampMaxRounds(limits.maxRounds),
        maxTurns: clampMaxTurns(limits.maxTurns),
      }),
    ),

  updateRoomFromServer: (roomId, finalMessages) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      persistRooms({
        ...state.rooms,
        [roomId]: { ...room, messages: finalMessages, updatedAt: new Date() },
      });
      return {
        rooms: {
          ...state.rooms,
          [roomId]: { ...room, messages: finalMessages, updatedAt: new Date() },
        },
      };
    }),

  createRoom: (name, description, agentIds, config) => {
    const roomId = crypto.randomUUID();
    const mode: GroupChatMode = config?.mode === 'judge-jury' ? 'judge-jury' : 'round-robin';
    const isJudgeJury = mode === 'judge-jury';
    const judgeAgentId = isJudgeJury ? config?.judgeAgentId : undefined;
    const room: GroupChatRoom = {
      id: roomId,
      name,
      description,
      agentIds,
      mode,
      ...defined('judgeAgentId', judgeAgentId),
      ...defined(
        'juryAgentIds',
        isJudgeJury ? (config?.juryAgentIds ?? []).filter((id) => id !== judgeAgentId) : undefined,
      ),
      ...defined('maxRounds', isJudgeJury ? clampMaxRounds(config?.maxRounds) : undefined),
      ...defined('maxTurns', isJudgeJury ? clampMaxTurns(config?.maxTurns) : undefined),
      messages: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      systemPrompt: '',
    };
    set((state) => {
      persistRooms({ ...state.rooms, [roomId]: room });
      return {
        rooms: { ...state.rooms, [roomId]: room },
        currentRoomId: roomId,
      };
    });
    return roomId;
  },

  deleteRoom: (roomId) =>
    set((state) => {
      const { [roomId]: _, ...rest } = state.rooms;
      persistRooms(rest);
      return {
        rooms: rest,
        currentRoomId: state.currentRoomId === roomId ? null : state.currentRoomId,
      };
    }),

  setCurrentRoom: (roomId) => set({ currentRoomId: roomId }),

  addAgentToRoom: (roomId, agentId) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room || room.agentIds.includes(agentId)) return state;
      const updated = { ...room, agentIds: [...room.agentIds, agentId], updatedAt: new Date() };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return {
        rooms: { ...state.rooms, [roomId]: updated },
      };
    }),

  removeAgentFromRoom: (roomId, agentId) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = { ...room, agentIds: room.agentIds.filter((id) => id !== agentId), updatedAt: new Date() };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return {
        rooms: { ...state.rooms, [roomId]: updated },
      };
    }),

  addMessage: (roomId, message) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = { ...room, messages: [...room.messages, message], updatedAt: new Date() };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return {
        rooms: { ...state.rooms, [roomId]: updated },
      };
    }),

  setMessageContent: (roomId, messageId, content) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = {
        ...room,
        messages: room.messages.map((msg) => (msg.id === messageId ? { ...msg, content } : msg)),
        updatedAt: new Date(),
      };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return { rooms: { ...state.rooms, [roomId]: updated } };
    }),

  removeMessage: (roomId, messageId) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = {
        ...room,
        messages: room.messages.filter((msg) => msg.id !== messageId),
        updatedAt: new Date(),
      };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return { rooms: { ...state.rooms, [roomId]: updated } };
    }),

  removeEmptyAssistantMessages: (roomId) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = {
        ...room,
        messages: room.messages.filter((msg) => !(msg.role === 'assistant' && !msg.content)),
        updatedAt: new Date(),
      };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return { rooms: { ...state.rooms, [roomId]: updated } };
    }),

  hydrateRooms: () => {
    const raw = readJsonStorage<Record<string, GroupChatRoom>>(ROOMS_STORAGE_KEY, {});
    const rooms: Record<string, GroupChatRoom> = {};
    for (const [id, room] of Object.entries(raw)) {
      if (!room || typeof room.id !== 'string') continue;
      rooms[id] = reviveRoom(room);
    }
    set((state) => ({
      rooms: { ...state.rooms, ...rooms },
      // Keep an existing selection; otherwise fall back to the first room.
      currentRoomId: state.currentRoomId ?? Object.keys(rooms)[0] ?? null,
    }));
  },

  setIsGenerating: (generating) => set({ isGenerating: generating }),

  addReaction: (roomId, messageId, emoji) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = {
        ...room,
        messages: addReactionToMessages(room.messages, messageId, emoji),
        updatedAt: new Date(),
      };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return { rooms: { ...state.rooms, [roomId]: updated } };
    }),

  removeReaction: (roomId, messageId, emoji) =>
    set((state) => {
      const room = state.rooms[roomId];
      if (!room) return state;
      const updated = {
        ...room,
        messages: removeReactionFromMessages(room.messages, messageId, emoji),
        updatedAt: new Date(),
      };
      persistRooms({ ...state.rooms, [roomId]: updated });
      return { rooms: { ...state.rooms, [roomId]: updated } };
    }),
}));
