import { create } from 'zustand';
import type { ChatMessage, TextGenerationParams, ChatMemoryConfig, ToolCallInfo } from '@lofiaistudio/shared';
import { DEFAULT_TEXT_PARAMS, DEFAULT_MEMORY_CONFIG } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  createStreamingSlice,
  addReactionToMessages,
  removeReactionFromMessages,
  STORAGE_KEYS,
  type StreamingSlice,
} from './shared';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { useModelStore } from './modelStore';
import type { SessionSummaryFormat, TextTemplate } from '@/components/panels/chat/types';
import {
  fetchChatSessionIds,
  fetchSessionMessages,
  createChatSession,
  saveChatMessage,
  updateChatMessage,
  deleteChatMessage,
  type ChatMessageUpdates,
} from '@/lib/services/chatService';

export interface ChatContextDoc {
  id: string;
  name: string;
  content: string;
  type: 'txt' | 'md' | 'pdf';
}

/** Fire-and-forget persistence of message updates (edits, reactions). */
function persistMessageUpdate(sessionId: string, messageId: string, updates: ChatMessageUpdates): void {
  void updateChatMessage(sessionId, messageId, updates).catch(() => {
    /* ignore */
  });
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

  sessionSummaryFormat: SessionSummaryFormat;
  setSessionSummaryFormat: (format: SessionSummaryFormat) => void;

  templates: TextTemplate[];
  saveTemplate: (name: string, description?: string) => TextTemplate;
  applyTemplate: (template: TextTemplate) => void;
  deleteTemplate: (id: string) => void;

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
  addMessage: (sessionId: string, message: ChatMessage, options?: { persist?: boolean }) => Promise<void>;
  updateMessage: (sessionId: string, messageId: string, content: string) => Promise<void>;
  removeMessage: (sessionId: string, messageId: string) => void;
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
      // Fetch every session's messages in parallel — sessions hydrate as a
      // batch instead of a slow sequential N+1.
      const entries = await Promise.all(
        sessionIds.map(async (id) => {
          try {
            return [id, await fetchSessionMessages(id)] as const;
          } catch {
            // Skip sessions whose messages cannot be loaded
            return null;
          }
        }),
      );

      set((state) => {
        const sessions = { ...state.sessions };
        for (const entry of entries) {
          if (!entry) continue;
          const [id, msgs] = entry;
          sessions[id] = msgs;
        }
        // Select the most recent hydrated session so the chat tab has
        // content after reload instead of spawning an empty session.
        const firstId = sessionIds[0];
        return {
          sessions,
          serverLoaded: true,
          currentSessionId: state.currentSessionId ?? firstId ?? null,
        };
      });
    } catch (err) {
      console.warn('Failed to hydrate chat from server:', err);
      // Mark the hydration *attempt* as done so callers can proceed
      // (e.g. create a fresh session while offline).
      set({ serverLoaded: true });
    }
  },
  systemPrompt: '',
  parameters: DEFAULT_TEXT_PARAMS,

  memory: { ...DEFAULT_MEMORY_CONFIG, enabled: false, mode: 'window', windowSize: 50, summaryFrequency: 30 },
  setMemory: (config) =>
    set((state) => ({
      memory: { ...state.memory, ...config },
    })),

  sttModel: null,
  setSttModel: (model) => set({ sttModel: model }),
  ttsModel: null,
  setTtsModel: (model) => set({ ttsModel: model }),

  sessionSummaryFormat: 'none',
  setSessionSummaryFormat: (format) => set({ sessionSummaryFormat: format }),

  templates: readJsonStorage<TextTemplate[]>(STORAGE_KEYS.chat.templates, []),
  saveTemplate: (name, description) => {
    const modelState = useModelStore.getState();
    const template: TextTemplate = {
      id: crypto.randomUUID(),
      name,
      ...defined('description', description?.trim() || undefined),
      createdAt: new Date().toISOString(),
      provider: modelState.selectedProvider.text,
      model: modelState.selectedModel.text,
      parameters: { ...get().parameters },
      systemPrompt: get().systemPrompt,
      sttModel: get().sttModel,
      ttsModel: get().ttsModel,
      sessionSummaryFormat: get().sessionSummaryFormat,
      memory: { ...get().memory },
    };
    set((state) => ({ templates: [template, ...state.templates] }));
    writeJsonStorage(STORAGE_KEYS.chat.templates, get().templates);
    return template;
  },
  applyTemplate: (template) => {
    const modelState = useModelStore.getState();
    modelState.setSelectedProvider('text', template.provider);
    modelState.setSelectedModel('text', template.model);
    set({
      parameters: { ...template.parameters },
      systemPrompt: template.systemPrompt,
      sttModel: template.sttModel,
      ttsModel: template.ttsModel,
      sessionSummaryFormat: template.sessionSummaryFormat,
      memory: { ...template.memory },
    });
  },
  deleteTemplate: (id) => {
    set((state) => ({ templates: state.templates.filter((t) => t.id !== id) }));
    writeJsonStorage(STORAGE_KEYS.chat.templates, get().templates);
  },

  addReaction: (sessionId, messageId, emoji) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = addReactionToMessages(messages, messageId, emoji);
      persistMessageUpdate(sessionId, messageId, {
        ...defined('reactions', updatedMessages.find((m) => m.id === messageId)?.reactions),
      });
      return {
        sessions: { ...state.sessions, [sessionId]: updatedMessages },
      };
    }),

  removeReaction: (sessionId, messageId, emoji) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = removeReactionFromMessages(messages, messageId, emoji);
      persistMessageUpdate(sessionId, messageId, {
        ...defined('reactions', updatedMessages.find((m) => m.id === messageId)?.reactions),
      });
      return {
        sessions: { ...state.sessions, [sessionId]: updatedMessages },
      };
    }),

  editMessage: (sessionId, messageId, newContent) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = messages.map((msg) =>
        msg.id === messageId ? { ...msg, content: newContent, edited: true } : msg,
      );
      persistMessageUpdate(sessionId, messageId, { content: newContent, edited: true });
      return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
    }),

  setToolCalls: (sessionId, messageId, toolCalls) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = messages.map((msg) => (msg.id === messageId ? { ...msg, toolCalls } : msg));
      return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
    }),

  updateToolCall: (sessionId, messageId, toolName, update) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = messages.map((msg) => {
        if (msg.id !== messageId) return msg;
        const toolCalls = (msg.toolCalls || []).map((tc) => (tc.name === toolName ? { ...tc, ...update } : tc));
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
    } catch {
      /* ignore */
    }
    return sessionId;
  },

  setCurrentSession: (sessionId) => set({ currentSessionId: sessionId }),

  addMessage: async (sessionId, message, options) => {
    set((state) => ({
      sessions: {
        ...state.sessions,
        [sessionId]: [...(state.sessions[sessionId] || []), message],
      },
    }));
    if (options?.persist === false) return;
    try {
      await saveChatMessage(sessionId, message);
    } catch {
      /* ignore */
    }
  },

  updateMessage: async (sessionId, messageId, content) => {
    let updated: ChatMessage | undefined;
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const nextMessages = messages.map((msg) => (msg.id === messageId ? { ...msg, content } : msg));
      updated = nextMessages.find((msg) => msg.id === messageId);
      return { sessions: { ...state.sessions, [sessionId]: nextMessages } };
    });
    // The streamed assistant reply is added as an unpersisted placeholder
    // (`addMessage` with `persist: false`), so the first time we persist it
    // we POST the finished message. Persisting an *already saved* message
    // needs a PUT endpoint — handled with the message edit/delete work.
    if (updated) {
      try {
        await saveChatMessage(sessionId, updated);
      } catch {
        /* ignore */
      }
    }
  },

  removeMessage: (sessionId, messageId) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      // Best-effort persistence: unknown ids (e.g. never-persisted streaming
      // placeholders) 404 on the server and are ignored.
      void deleteChatMessage(sessionId, messageId).catch(() => {
        /* ignore */
      });
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: messages.filter((message) => message.id !== messageId),
        },
      };
    }),

  setSystemPrompt: (prompt) => set({ systemPrompt: prompt }),
  setParameters: (params) =>
    set((state) => ({
      parameters: { ...state.parameters, ...params },
    })),

  // Composer state
  input: '',
  setInput: (input) => set({ input }),
  replyToId: null,
  setReplyToId: (replyToId) => set({ replyToId }),

  // Context documents
  contextDocs: [],
  addContextDoc: (doc) =>
    set((state) => ({
      contextDocs: [...state.contextDocs, doc],
    })),
  removeContextDoc: (id) =>
    set((state) => ({
      contextDocs: state.contextDocs.filter((doc) => doc.id !== id),
    })),
}));
