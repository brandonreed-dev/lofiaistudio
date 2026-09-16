import { create } from 'zustand';
import type { GroupChatRoom, GroupChatMessage } from '@lofiaistudio/shared';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { STORAGE_KEYS } from './shared/storageKeys';
import {
  createMultiStreamingSlice,
  addReactionToMessages,
  removeReactionFromMessages,
  type MultiStreamingSlice,
} from './shared';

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

  createRoom: (name: string, description: string, agentIds: string[]) => string;
  deleteRoom: (roomId: string) => void;
  setCurrentRoom: (roomId: string | null) => void;
  addAgentToRoom: (roomId: string, agentId: string) => void;
  removeAgentFromRoom: (roomId: string, agentId: string) => void;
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
  updateRoomFromServer: (roomId: string, finalMessages: GroupChatMessage[]) => void;
}

const ORCHESTRATOR_DEFAULTS = {
  conversationRounds: 1,
  currentSpeakingAgentId: null as string | null,
  currentRound: 0,
  totalRounds: 0,
  turnProgress: '',
};

const ROOMS_STORAGE_KEY = STORAGE_KEYS.groupChat.rooms;
/** Rooms carry `Date` fields that JSON round-trips as strings — revive them. */
function reviveRoom(room: GroupChatRoom): GroupChatRoom {
  return {
    ...room,
    createdAt: new Date(room.createdAt),
    updatedAt: new Date(room.updatedAt),
    messages: room.messages.map((message) => ({
      ...message,
      timestamp: new Date(message.timestamp),
    })),
  };
}

function persistRooms(rooms: Record<string, GroupChatRoom>): void {
  writeJsonStorage(ROOMS_STORAGE_KEY, rooms);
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

  updateRoomFromServer: (roomId, finalMessages) => set((state) => {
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

  createRoom: (name, description, agentIds) => {
    const roomId = crypto.randomUUID();
    const room: GroupChatRoom = {
      id: roomId,
      name,
      description,
      agentIds,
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

  deleteRoom: (roomId) => set((state) => {
    const { [roomId]: _, ...rest } = state.rooms;
    persistRooms(rest);
    return {
      rooms: rest,
      currentRoomId: state.currentRoomId === roomId ? null : state.currentRoomId,
    };
  }),

  setCurrentRoom: (roomId) => set({ currentRoomId: roomId }),

  addAgentToRoom: (roomId, agentId) => set((state) => {
    const room = state.rooms[roomId];
    if (!room || room.agentIds.includes(agentId)) return state;
    const updated = { ...room, agentIds: [...room.agentIds, agentId], updatedAt: new Date() };
    persistRooms({ ...state.rooms, [roomId]: updated });
    return {
      rooms: { ...state.rooms, [roomId]: updated },
    };
  }),

  removeAgentFromRoom: (roomId, agentId) => set((state) => {
    const room = state.rooms[roomId];
    if (!room) return state;
    const updated = { ...room, agentIds: room.agentIds.filter(id => id !== agentId), updatedAt: new Date() };
    persistRooms({ ...state.rooms, [roomId]: updated });
    return {
      rooms: { ...state.rooms, [roomId]: updated },
    };
  }),

  addMessage: (roomId, message) => set((state) => {
    const room = state.rooms[roomId];
    if (!room) return state;
    const updated = { ...room, messages: [...room.messages, message], updatedAt: new Date() };
    persistRooms({ ...state.rooms, [roomId]: updated });
    return {
      rooms: { ...state.rooms, [roomId]: updated },
    };
  }),

  setMessageContent: (roomId, messageId, content) => set((state) => {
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

  removeMessage: (roomId, messageId) => set((state) => {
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

  removeEmptyAssistantMessages: (roomId) => set((state) => {
    const room = state.rooms[roomId];
    if (!room) return state;
    const updated = {
      ...room,
      messages: room.messages.filter(
        (msg) => !(msg.role === 'assistant' && !msg.content)
      ),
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
      currentRoomId: state.currentRoomId ?? (Object.keys(rooms)[0] ?? null),
    }));
  },

  setIsGenerating: (generating) => set({ isGenerating: generating }),

  addReaction: (roomId, messageId, emoji) => set((state) => {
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

  removeReaction: (roomId, messageId, emoji) => set((state) => {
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