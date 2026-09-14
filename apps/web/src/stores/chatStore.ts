import { create } from 'zustand';
import type {
  ChatMessage,
  TextGenerationParams,
  ChatMemoryConfig,
  ToolCallInfo,
} from '@lofiaistudio/shared';
import { DEFAULT_TEXT_PARAMS, DEFAULT_MEMORY_CONFIG } from '@lofiaistudio/shared';
import { createStreamingSlice, addReactionToMessages, removeReactionFromMessages, type StreamingSlice } from './shared';
import {
  fetchChatSessionIds,
  fetchSessionMessages,
  createChatSession,
  saveChatMessage,
} from '@/lib/services/chatService';

export interface ChatContextDoc {
  id: string;
  name: string;
  content: string;
  type: 'txt' | 'md' | 'pdf';
}

interface ChatState extends StreamingSlice {
  sessions: Record<string, ChatMessage[]>;
  currentSessionId: string | null;
  systemPrompt: string;
  parameters: TextGenerationParams;

  memory: ChatMemoryConfig;
  setMemory: (config: Partial<ChatMemoryConfig>) => void;

  sttModel: string | null;
  setSttModel: (model: string | null) => void;
  ttsModel: string | null;
  setTtsModel: (model: string | null) => void;

  addReaction: (sessionId: string, messageId: string, emoji: string) => void;
  removeReaction: (sessionId: string, messageId: string, emoji: string) => void;
  editMessage: (sessionId: string, messageId: string, newContent: string) => void;

  setToolCalls: (sessionId: string, messageId: string, toolCalls: ToolCallInfo[]) => void;
  updateToolCall: (sessionId: string, messageId: string, toolName: string, update: Partial<ToolCallInfo>) => void;

  serverLoaded: boolean;
  hydrateFromServer: () => Promise<void>;

  splitActive: boolean;
  setSplitActive: (active: boolean) => void;
  splitSessionId: string | null;
  setSplitSessionId: (id: string | null) => void;

  createSession: () => Promise<string>;
  setCurrentSession: (sessionId: string) => void;
  addMessage: (sessionId: string, message: ChatMessage) => Promise<void>;
  updateLastMessage: (sessionId: string, content: string) => void;
  removeLastMessage: (sessionId: string) => void;
  setSystemPrompt: (prompt: string) => void;
  setParameters: (params: Partial<TextGenerationParams>) => void;

  // Composer state (shared by the chat tab, templates overlay, and panel header)
  input: string;
  setInput: (value: string) => void;
  replyToId: string | null;
  setReplyToId: (id: string | null) => void;

  // Context documents for the current chat
  contextDocs: ChatContextDoc[];
  addContextDoc: (doc: ChatContextDoc) => void;
  removeContextDoc: (id: string) => void;
}

export const useChatStore = create<ChatState>((set, get, api) => ({
  sessions: {},
  currentSessionId: null,
  serverLoaded: false,

  splitActive: false,
  setSplitActive: (active) => set({ splitActive: active }),
  splitSessionId: null,
  setSplitSessionId: (id) => set({ splitSessionId: id }),

  // Streaming state (isGenerating, streamingContent, appends) via shared slice
  ...createStreamingSlice<ChatState>()(set, get, api),

  hydrateFromServer: async () => {
    try {
      const sessionIds = await fetchChatSessionIds();
      const entries: Array<[string, ChatMessage[]]> = [];
      for (const id of sessionIds) {
        try {
          entries.push([id, await fetchSessionMessages(id)]);
        } catch {
          // Skip sessions whose messages cannot be loaded
        }
      }

      set((state) => {
        const sessions = { ...state.sessions };
        for (const [id, msgs] of entries) {
          sessions[id] = msgs;
        }
        return { sessions, serverLoaded: true };
      });
    } catch (err) {
      console.warn('Failed to hydrate chat from server:', err);
    }
  },
  systemPrompt: '',
  parameters: DEFAULT_TEXT_PARAMS,

  memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false, mode: 'window', windowSize: 50, summaryFrequency: 30 },
  setMemory: (config) => set((state) => ({
    memory: { ...state.memory, ...config },
  })),

  sttModel: null,
  setSttModel: (model) => set({ sttModel: model }),
  ttsModel: null,
  setTtsModel: (model) => set({ ttsModel: model }),

  addReaction: (sessionId, messageId, emoji) => set((state) => {
    const messages = state.sessions[sessionId];
    if (!messages) return state;
    return {
      sessions: { ...state.sessions, [sessionId]: addReactionToMessages(messages, messageId, emoji) },
    };
  }),

  removeReaction: (sessionId, messageId, emoji) => set((state) => {
    const messages = state.sessions[sessionId];
    if (!messages) return state;
    return {
      sessions: { ...state.sessions, [sessionId]: removeReactionFromMessages(messages, messageId, emoji) },
    };
  }),

  editMessage: (sessionId, messageId, newContent) => set((state) => {
    const messages = state.sessions[sessionId];
    if (!messages) return state;
    const updatedMessages = messages.map(msg =>
      msg.id === messageId ? { ...msg, content: newContent, edited: true } : msg
    );
    return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
  }),

  setToolCalls: (sessionId, messageId, toolCalls) => set((state) => {
    const messages = state.sessions[sessionId];
    if (!messages) return state;
    const updatedMessages = messages.map(msg =>
      msg.id === messageId ? { ...msg, toolCalls } : msg
    );
    return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
  }),

  updateToolCall: (sessionId, messageId, toolName, update) => set((state) => {
    const messages = state.sessions[sessionId];
    if (!messages) return state;
    const updatedMessages = messages.map(msg => {
      if (msg.id !== messageId) return msg;
      const toolCalls = (msg.toolCalls || []).map(tc =>
        tc.name === toolName ? { ...tc, ...update } : tc
      );
      return { ...msg, toolCalls };
    });
    return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
  }),

  createSession: async () => {
    const sessionId = crypto.randomUUID();
    set((state) => ({
      sessions: { ...state.sessions, [sessionId]: [] },
      currentSessionId: sessionId,
    }));
    try {
      await createChatSession(sessionId);
    } catch { /* ignore */ }
    return sessionId;
  },

  setCurrentSession: (sessionId) => set({ currentSessionId: sessionId }),

  addMessage: async (sessionId, message) => {
    set((state) => ({
      sessions: {
        ...state.sessions,
        [sessionId]: [...(state.sessions[sessionId] || []), message],
      },
    }));
    try {
      await saveChatMessage(sessionId, message);
    } catch { /* ignore */ }
  },

  updateLastMessage: (sessionId, content) => set((state) => {
    const messages = state.sessions[sessionId] || [];
    if (messages.length > 0) {
      const updatedMessages = [...messages];
      updatedMessages[updatedMessages.length - 1] = {
        ...updatedMessages[updatedMessages.length - 1],
        content,
      };
      return {
        sessions: { ...state.sessions, [sessionId]: updatedMessages },
      };
    }
    return state;
  }),

  removeLastMessage: (sessionId) => set((state) => {
    const messages = state.sessions[sessionId] || [];
    if (messages.length === 0) return state;
    return {
      sessions: { ...state.sessions, [sessionId]: messages.slice(0, -1) },
    };
  }),

  setSystemPrompt: (prompt) => set({ systemPrompt: prompt }),
  setParameters: (params) => set((state) => ({
    parameters: { ...state.parameters, ...params },
  })),

  // Composer state
  input: '',
  setInput: (input) => set({ input }),
  replyToId: null,
  setReplyToId: (replyToId) => set({ replyToId }),

  // Context documents
  contextDocs: [],
  addContextDoc: (doc) => set((state) => ({
    contextDocs: [...state.contextDocs, doc],
  })),
  removeContextDoc: (id) => set((state) => ({
    contextDocs: state.contextDocs.filter((doc) => doc.id !== id),
  })),
}));