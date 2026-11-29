import { create } from 'zustand';
import type {
  ChatMessage,
  ChatSession,
  TextGenerationParams,
  ChatMemoryConfig,
  ChatApprovalRequest,
  ChatFileReference,
  ChatImageAttachment,
  ToolCallInfo,
} from '@lofiaistudio/shared';
import { DEFAULT_TEXT_PARAMS, DEFAULT_MEMORY_CONFIG, newId } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  createPromptTemplatesSlice,
  createStreamingSlice,
  addReactionToMessages,
  removeReactionFromMessages,
  STORAGE_KEYS,
  type PromptTemplatesSlice,
  type StreamingSlice,
} from './shared';
import { readJsonStorage, writeJsonStorage } from '@/lib/storage';
import { useModelStore } from './modelStore';
import { projectIdForCreate, isInCurrentScope } from './projectScopeStore';
import type { ChatPromptTemplate, SessionSummaryFormat, TextTemplate } from '@/components/panels/chat/types';
import {
  fetchChatSessions,
  fetchSessionMessages,
  createChatSession,
  createChatSessionRecord,
  renameChatSession,
  deleteChatSession,
  saveChatMessage,
  updateChatMessage,
  deleteChatMessage,
  sendToolApproval,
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

/** A tag is stored without its leading `#` and with surrounding whitespace removed. */
export function normalizeMessageTag(tag: string): string {
  return tag.trim().replace(/^#+/, '').trim();
}

interface ChatState extends StreamingSlice, PromptTemplatesSlice<ChatPromptTemplate> {
  sessions: Record<string, ChatMessage[]>;
  /** Session metadata (name, timestamps, message count) keyed by session id. */
  sessionMeta: Record<string, ChatSession>;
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
  updateTemplate: (id: string, patch: Partial<Pick<TextTemplate, 'name' | 'description' | 'systemPrompt'>>) => void;
  deleteTemplate: (id: string) => void;

  addReaction: (sessionId: string, messageId: string, emoji: string) => void;
  removeReaction: (sessionId: string, messageId: string, emoji: string) => void;
  addTag: (sessionId: string, messageId: string, tag: string) => void;
  removeTag: (sessionId: string, messageId: string, tag: string) => void;
  editMessage: (sessionId: string, messageId: string, newContent: string) => void;

  setToolCalls: (
    sessionId: string,
    messageId: string,
    toolCalls: ToolCallInfo[],
    options?: { persist?: boolean },
  ) => void;
  /**
   * The write the server is holding for this conversation, if any.
   *
   * At most one: the tool loop awaits its answer, so a second card could only be drawn for a call that
   * is not actually waiting. Cleared when answered, when the reply ends, and when the call is skipped.
   */
  pendingApproval: ChatApprovalRequest | null;
  setPendingApproval: (request: ChatApprovalRequest | null) => void;
  /** Answer the held call. `false` when the stream is already gone. */
  answerApproval: (approved: boolean) => boolean;
  updateToolCall: (sessionId: string, messageId: string, toolName: string, update: Partial<ToolCallInfo>) => void;

  serverLoaded: boolean;
  hydrateFromServer: () => Promise<void>;

  splitActive: boolean;
  setSplitActive: (active: boolean) => void;
  splitSessionId: string | null;
  setSplitSessionId: (id: string | null) => void;

  createSession: (options?: { name?: string; tags?: string[] }) => Promise<string>;
  setCurrentSession: (sessionId: string) => void;
  /** Renames a session (local metadata + server PUT). */
  renameSession: (sessionId: string, name: string) => Promise<void>;
  /** Deletes a session and its messages. */
  deleteSession: (sessionId: string) => Promise<void>;
  /**
   * Forks a session into a new chat. Passing a message id copies the history up
   * to and including that message (the per-message "Branch" action); omitting it
   * copies the whole conversation (the history row action).
   */
  branchSession: (sessionId: string, upToMessageId?: string) => Promise<string | null>;
  /** Session ids pinned to the top of the chat sidebar (persisted locally). */
  pinnedSessionIds: string[];
  togglePinnedSession: (sessionId: string) => void;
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

  /** Plan mode: the server answers with a plan and never runs a tool. */
  planMode: boolean;
  setPlanMode: (enabled: boolean) => void;

  /**
   * Choices mode: the server may end the reply with the structured `choices` block the client
   * renders as buttons. Opt-in because models tend to append the block to *every* reply once the
   * instruction is in the system prompt.
   */
  allowChoices: boolean;
  setAllowChoices: (enabled: boolean) => void;

  /** Indexed vector collections the next turn retrieves from. */
  ragCollectionIds: string[];
  toggleRagCollection: (id: string) => void;
  clearRagCollections: () => void;

  /** Files referenced by path for the next turn; their contents are never copied into the store. */
  fileReferences: ChatFileReference[];
  addFileReference: (reference: ChatFileReference) => void;
  removeFileReference: (reference: ChatFileReference) => void;
  clearFileReferences: () => void;

  /** Images attached for the next turn (base64 data URLs); cleared once the turn is sent. */
  imageAttachments: ChatImageAttachment[];
  addImageAttachment: (image: ChatImageAttachment) => void;
  removeImageAttachment: (image: ChatImageAttachment) => void;
  clearImageAttachments: () => void;
}

export const useChatStore = create<ChatState>((set, get, api) => ({
  sessions: {},
  sessionMeta: {},
  currentSessionId: null,
  serverLoaded: false,
  /** No tool call is held until a run holds one. */
  pendingApproval: null,

  pinnedSessionIds: readJsonStorage<string[]>(STORAGE_KEYS.chat.pinnedSessions, []),

  splitActive: false,
  setSplitActive: (active) => set({ splitActive: active }),
  splitSessionId: null,
  setSplitSessionId: (id) => set({ splitSessionId: id }),

  // Streaming state (isGenerating, streamingContent, appends) via shared slice
  ...createStreamingSlice<ChatState>()(set, get, api),
  // Reusable prompt snippets for the composer (the Prompts tab and its popup).
  ...createPromptTemplatesSlice<ChatState, ChatPromptTemplate>({
    storageKey: STORAGE_KEYS.chat.promptTemplates,
    prepend: true,
  })(set, get, api),

  hydrateFromServer: async () => {
    try {
      // The list endpoint already carries every session's metadata (name,
      // timestamps, message count) — keep it so the sidebar/history can render
      // titles and grouping without a second round-trip.
      const sessions = await fetchChatSessions();
      // Fetch every session's messages in parallel — sessions hydrate as a
      // batch instead of a slow sequential N+1.
      const entries = await Promise.all(
        sessions.map(async (session) => {
          try {
            return [session.id, await fetchSessionMessages(session.id)] as const;
          } catch {
            // Skip sessions whose messages cannot be loaded
            return null;
          }
        }),
      );

      set((state) => {
        const nextSessions = { ...state.sessions };
        const sessionMeta = { ...state.sessionMeta };
        for (const session of sessions) sessionMeta[session.id] = session;
        for (const entry of entries) {
          if (!entry) continue;
          const [id, msgs] = entry;
          nextSessions[id] = msgs;
        }
        // Select the most recent hydrated session so the chat tab has
        // content after reload instead of spawning an empty session.
        //
        // "Most recent **in scope**": auto-selecting a conversation the scope excludes would open a
        // thread that the sidebar does not list, and the panel would contradict itself on first paint.
        const firstId = sessions.find((session) => isInCurrentScope(session))?.id;
        return {
          sessions: nextSessions,
          sessionMeta,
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
      id: newId(),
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
  updateTemplate: (id, patch) => {
    set((state) => ({
      templates: state.templates.map((template) => {
        if (template.id !== id) return template;
        const next = { ...template };
        if (patch.name !== undefined) next.name = patch.name.trim() || template.name;
        if (patch.description !== undefined) {
          const description = patch.description.trim();
          if (description) next.description = description;
          else delete next.description;
        }
        if (patch.systemPrompt !== undefined) next.systemPrompt = patch.systemPrompt;
        return next;
      }),
    }));
    writeJsonStorage(STORAGE_KEYS.chat.templates, get().templates);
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

  addTag: (sessionId, messageId, tag) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const normalized = normalizeMessageTag(tag);
      if (!normalized) return state;
      const target = messages.find((message) => message.id === messageId);
      if (!target) return state;
      const tags = target.tags ?? [];
      if (tags.some((existing) => existing.toLowerCase() === normalized.toLowerCase())) return state;
      const nextTags = [...tags, normalized];
      const updatedMessages = messages.map((message) =>
        message.id === messageId ? { ...message, tags: nextTags } : message,
      );
      persistMessageUpdate(sessionId, messageId, { tags: nextTags });
      return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
    }),

  removeTag: (sessionId, messageId, tag) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const normalized = normalizeMessageTag(tag).toLowerCase();
      if (!normalized) return state;
      const target = messages.find((message) => message.id === messageId);
      if (!target?.tags?.length) return state;
      const nextTags = target.tags.filter((existing) => existing.toLowerCase() !== normalized);
      if (nextTags.length === target.tags.length) return state;
      const updatedMessages = messages.map((message) =>
        message.id === messageId ? { ...message, tags: nextTags } : message,
      );
      persistMessageUpdate(sessionId, messageId, { tags: nextTags });
      return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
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

  setToolCalls: (sessionId, messageId, toolCalls, options) =>
    set((state) => {
      const messages = state.sessions[sessionId];
      if (!messages) return state;
      const updatedMessages = messages.map((msg) => (msg.id === messageId ? { ...msg, toolCalls } : msg));
      // Live updates during a stream stay local (`persist: false`) and the finished list is written
      // once, so a four-call reply costs one PUT rather than four.
      if (options?.persist !== false) {
        persistMessageUpdate(sessionId, messageId, { toolCalls });
      }
      return { sessions: { ...state.sessions, [sessionId]: updatedMessages } };
    }),

  setPendingApproval: (pendingApproval) => set({ pendingApproval }),

  answerApproval: (approved) => {
    const request = get().pendingApproval;
    if (!request) return false;
    // Cleared first: a second click (or a double-click) must not send a second decision for one call.
    set({ pendingApproval: null });
    return sendToolApproval(request.requestId, request.callId, approved);
  },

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

  createSession: async (options) => {
    const sessionId = newId();
    const now = new Date().toISOString();
    const name = options?.name?.trim() || 'New Chat';
    const tags = options?.tags ?? [];
    // Read at creation time, not render time: the scope may have changed since the panel mounted.
    const projectId = projectIdForCreate();
    const meta: ChatSession = {
      id: sessionId,
      name,
      modelId: useModelStore.getState().selectedModel.text ?? '',
      pinnedMessageIds: [],
      tags: [...tags],
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
      projectId,
    };
    set((state) => ({
      sessions: { ...state.sessions, [sessionId]: [] },
      sessionMeta: { ...state.sessionMeta, [sessionId]: meta },
      currentSessionId: sessionId,
    }));
    try {
      await createChatSession(sessionId, { name, tags, projectId });
    } catch {
      /* ignore */
    }
    return sessionId;
  },

  setCurrentSession: (sessionId) => set({ currentSessionId: sessionId }),

  renameSession: async (sessionId, name) => {
    const trimmed = name.trim();
    const existing = get().sessionMeta[sessionId];
    // No local metadata means the session is not loaded — a rename here would
    // write to the server for something the panel cannot show.
    if (!trimmed || !existing) return;
    set((state) => ({
      sessionMeta: { ...state.sessionMeta, [sessionId]: { ...existing, name: trimmed } },
    }));
    try {
      await renameChatSession(sessionId, trimmed);
    } catch {
      /* ignore — the rename simply does not persist */
    }
  },

  deleteSession: async (sessionId) => {
    set((state) => {
      const { [sessionId]: _removed, ...restSessions } = state.sessions;
      const { [sessionId]: _removedMeta, ...restMeta } = state.sessionMeta;
      return {
        sessions: restSessions,
        sessionMeta: restMeta,
        currentSessionId: state.currentSessionId === sessionId ? null : state.currentSessionId,
        pinnedSessionIds: state.pinnedSessionIds.filter((id) => id !== sessionId),
      };
    });
    writeJsonStorage(STORAGE_KEYS.chat.pinnedSessions, get().pinnedSessionIds);
    try {
      await deleteChatSession(sessionId);
    } catch {
      /* ignore — the session is gone locally either way */
    }
  },

  branchSession: async (sessionId, upToMessageId) => {
    const source = get().sessions[sessionId];
    if (!source || source.length === 0) return null;
    // Copy up to (and including) the chosen message, or the whole conversation.
    const cutIndex = upToMessageId ? source.findIndex((m) => m.id === upToMessageId) : source.length - 1;
    const messages = cutIndex >= 0 ? source.slice(0, cutIndex + 1) : source;
    // Give the copy its own message ids once, and persist exactly those.
    const branchMessages = messages.map((message) => ({ ...message, id: newId() }));

    const branchId = newId();
    const now = new Date().toISOString();
    const meta: ChatSession = {
      id: branchId,
      name: `Branch of ${sessionId.slice(0, 8)}`,
      modelId: get().sessionMeta[sessionId]?.modelId ?? '',
      pinnedMessageIds: [],
      tags: [],
      branchParentId: sessionId,
      branchRootId: get().sessionMeta[sessionId]?.branchRootId ?? sessionId,
      messageCount: branchMessages.length,
      createdAt: now,
      updatedAt: now,
      // A branch belongs where its parent does, not where the Studio happens to be scoped.
      ...(get().sessionMeta[sessionId]?.projectId
        ? { projectId: get().sessionMeta[sessionId]!.projectId as string }
        : {}),
    };
    set((state) => ({
      sessions: { ...state.sessions, [branchId]: branchMessages },
      sessionMeta: { ...state.sessionMeta, [branchId]: meta },
      currentSessionId: branchId,
    }));
    try {
      await createChatSessionRecord({
        id: branchId,
        name: meta.name,
        modelId: meta.modelId,
        branchParentId: sessionId,
        ...defined('branchRootId', meta.branchRootId),
        ...defined('projectId', meta.projectId),
      });
      for (const message of branchMessages) {
        await saveChatMessage(branchId, message);
      }
    } catch {
      /* ignore — branching failed; keep the local copy */
    }
    return branchId;
  },

  togglePinnedSession: (sessionId) => {
    set((state) => ({
      pinnedSessionIds: state.pinnedSessionIds.includes(sessionId)
        ? state.pinnedSessionIds.filter((id) => id !== sessionId)
        : [sessionId, ...state.pinnedSessionIds],
    }));
    writeJsonStorage(STORAGE_KEYS.chat.pinnedSessions, get().pinnedSessionIds);
  },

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
  planMode: false,
  setPlanMode: (enabled) => set({ planMode: enabled }),
  allowChoices: false,
  setAllowChoices: (enabled) => set({ allowChoices: enabled }),
  ragCollectionIds: [],
  toggleRagCollection: (id) =>
    set((state) => ({
      ragCollectionIds: state.ragCollectionIds.includes(id)
        ? state.ragCollectionIds.filter((entry) => entry !== id)
        : [...state.ragCollectionIds, id],
    })),
  clearRagCollections: () => set({ ragCollectionIds: [] }),
  addContextDoc: (doc) =>
    set((state) => ({
      contextDocs: [...state.contextDocs, doc],
    })),
  removeContextDoc: (id) =>
    set((state) => ({
      contextDocs: state.contextDocs.filter((doc) => doc.id !== id),
    })),

  fileReferences: [],
  addFileReference: (reference) =>
    set((state) => {
      const exists = state.fileReferences.some(
        (entry) => entry.sourceId === reference.sourceId && entry.relativePath === reference.relativePath,
      );
      return exists ? state : { fileReferences: [...state.fileReferences, reference] };
    }),
  removeFileReference: (reference) =>
    set((state) => ({
      fileReferences: state.fileReferences.filter(
        (entry) => !(entry.sourceId === reference.sourceId && entry.relativePath === reference.relativePath),
      ),
    })),
  clearFileReferences: () => set({ fileReferences: [] }),

  imageAttachments: [],
  addImageAttachment: (image) =>
    set((state) => {
      if (state.imageAttachments.some((entry) => entry.name === image.name && entry.dataUrl === image.dataUrl)) {
        return state;
      }
      return { imageAttachments: [...state.imageAttachments, image] };
    }),
  removeImageAttachment: (image) =>
    set((state) => ({
      imageAttachments: state.imageAttachments.filter(
        (entry) => !(entry.name === image.name && entry.dataUrl === image.dataUrl),
      ),
    })),
  clearImageAttachments: () => set({ imageAttachments: [] }),
}));
