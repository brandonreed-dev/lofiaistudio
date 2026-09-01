import { create } from 'zustand';
import type { InboxAccount, InboxMessage, InboxFolder, InboxSummary, EmailAccountConfig, ComposeEmailRequest, ScheduledEmail, EmailAISummary, EmailClassification, SmartReplyOption, WritingStyle, EmailThreadTurn } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

type InboxAccountMap = Record<string, InboxAccount>;
type InboxMessageMap = Record<string, InboxMessage[]>;

interface InboxState {
  accounts: InboxAccount[];
  emailAccounts: EmailAccountConfig[];
  messages: InboxMessageMap;
  selectedAccountId: string | null;
  folder: InboxFolder;
  searchQuery: string;
  isLoading: boolean;
  summary: InboxSummary | null;
  scheduledEmails: ScheduledEmail[];
  syncStatus: Record<string, { syncing: boolean; lastResult?: string }>;

  loadAccounts: () => Promise<void>;
  loadMessages: (accountId?: string, folder?: InboxFolder) => Promise<void>;
  setSelectedAccount: (accountId: string | null) => void;
  setFolder: (folder: InboxFolder) => void;
  setSearchQuery: (query: string) => void;
  markRead: (messageId: string, read: boolean) => Promise<void>;
  toggleStar: (messageId: string, starred: boolean) => Promise<void>;
  moveMessage: (messageId: string, folder: InboxFolder) => Promise<void>;
  loadSummary: () => Promise<void>;
  // Email sync actions
  loadEmailAccounts: () => Promise<void>;
  saveEmailAccount: (config: EmailAccountConfig) => Promise<void>;
  deleteEmailAccount: (accountId: string) => Promise<void>;
  testEmailConnection: (config: Partial<EmailAccountConfig>) => Promise<{ success: boolean; error?: string; folders?: string[] }>;
  syncAccount: (accountId: string) => Promise<{ added: number; updated: number; errors: string[] }>;
  syncAllAccounts: () => Promise<void>;
    // Compose actions
  sendEmail: (request: ComposeEmailRequest) => Promise<{ success: boolean; error?: string }>;
  scheduleEmail: (accountId: string, request: ComposeEmailRequest, scheduledAt: string) => Promise<void>;
  loadScheduledEmails: () => Promise<void>;
  cancelScheduledEmail: (id: string) => Promise<void>;
  // AI actions
  summarizeMessage: (messageId: string) => Promise<EmailAISummary | null>;
  generateSmartReplies: (messageId: string, style?: WritingStyle) => Promise<SmartReplyOption[]>;
  classifyMessage: (messageId: string) => Promise<EmailClassification | null>;
  extractWritingStyle: (accountId: string) => Promise<WritingStyle | null>;
  translateMessage: (messageId: string, targetLanguage: string) => Promise<string>;
  parseThread: (messageId: string) => Promise<EmailThreadTurn[]>;
  getCachedSummary: (messageId: string) => EmailAISummary | null;
  // AI state caches
  aiSummaries: Record<string, EmailAISummary>;
  aiReplies: Record<string, SmartReplyOption[]>;
  aiTags: Record<string, EmailClassification>;
}

export const useInboxStore = create<InboxState>((set, get) => ({
  accounts: [],
  emailAccounts: [],
  messages: {},
  selectedAccountId: null,
  folder: 'inbox',
  searchQuery: '',
  isLoading: false,
  summary: null,
    scheduledEmails: [],
  syncStatus: {},
  aiSummaries: {},
  aiReplies: {},
  aiTags: {},

  loadAccounts: async () => {
    set({ isLoading: true });
    try {
      const accounts = await api<InboxAccount[]>('/api/inbox/accounts');
      set({ accounts, isLoading: false });
    } catch {
      set({ isLoading: false });
    }
  },

  loadMessages: async (accountId, folder) => {
    set({ isLoading: true });
    try {
      const targetAccount = accountId ?? get().selectedAccountId;
      const targetFolder = folder ?? get().folder;
      const qs = new URLSearchParams();
      if (targetAccount) qs.set('accountId', targetAccount);
      qs.set('folder', targetFolder);
      const messages = await api<InboxMessage[]>(`/api/inbox/messages?${qs.toString()}`);
      const key = targetAccount ?? 'all';
      set((state) => ({
        messages: { ...state.messages, [key]: messages },
        isLoading: false,
      }));
    } catch {
      set({ isLoading: false });
    }
  },

  setSelectedAccount: (accountId) => set({ selectedAccountId: accountId }),
  setFolder: (folder) => set({ folder }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  markRead: async (messageId, read) => {
    await api(`/api/inbox/messages/${messageId}/read`, {
      method: 'POST',
      body: JSON.stringify({ read }),
    });
    set((state) => ({
      messages: Object.fromEntries(
        Object.entries(state.messages).map(([key, list]) => [
          key,
          list.map((m) => (m.id === messageId ? { ...m, read } : m)),
        ])
      ),
    }));
  },

  toggleStar: async (messageId, starred) => {
    await api(`/api/inbox/messages/${messageId}/star`, {
      method: 'POST',
      body: JSON.stringify({ starred }),
    });
    set((state) => ({
      messages: Object.fromEntries(
        Object.entries(state.messages).map(([key, list]) => [
          key,
          list.map((m) => (m.id === messageId ? { ...m, starred } : m)),
        ])
      ),
    }));
  },

  moveMessage: async (messageId, folder) => {
    await api(`/api/inbox/messages/${messageId}/move`, {
      method: 'POST',
      body: JSON.stringify({ folder }),
    });
    set((state) => ({
      messages: Object.fromEntries(
        Object.entries(state.messages).map(([key, list]) => [
          key,
          list
            .filter((m) => m.id !== messageId)
            .map((m) => (m.id === messageId ? { ...m, folder } : m)),
        ])
      ),
    }));
  },

  loadSummary: async () => {
    try {
      const summary = await api<InboxSummary>('/api/inbox/summary');
      set({ summary });
    } catch {
      // ignore
    }
  },

  // ── Email Sync Actions ──

  loadEmailAccounts: async () => {
    try {
      const accounts = await api<EmailAccountConfig[]>('/api/inbox/accounts');
      set({ emailAccounts: accounts.filter((a) => ['email', 'gmail', 'apple-mail'].includes(a.provider)) });
    } catch {
      // ignore
    }
  },

  saveEmailAccount: async (config) => {
    await api('/api/inbox/accounts', { method: 'POST', body: JSON.stringify(config) });
    await get().loadEmailAccounts();
  },

  deleteEmailAccount: async (accountId) => {
    await api(`/api/inbox/accounts/${accountId}`, { method: 'DELETE' });
    await get().loadEmailAccounts();
  },

  testEmailConnection: async (config) => {
    try {
      const result = await api<{ success: boolean; error?: string; folders?: string[] }>('/api/inbox/accounts/test', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      return result;
    } catch {
      return { success: false, error: 'Connection failed' };
    }
  },

  syncAccount: async (accountId) => {
    set((state) => ({ syncStatus: { ...state.syncStatus, [accountId]: { syncing: true } } }));
    try {
      const result = await api<{ added: number; updated: number; errors: string[] }>(`/api/inbox/accounts/${accountId}/sync`, { method: 'POST' });
      set((state) => ({ syncStatus: { ...state.syncStatus, [accountId]: { syncing: false, lastResult: `+${result.added} new, ~${result.updated} updated` } } }));
      await get().loadMessages();
      await get().loadSummary();
      return result;
    } catch (err) {
      set((state) => ({ syncStatus: { ...state.syncStatus, [accountId]: { syncing: false, lastResult: 'Sync failed' } } }));
      return { added: 0, updated: 0, errors: [(err as Error).message] };
    }
  },

  syncAllAccounts: async () => {
    set({ isLoading: true });
    try {
      await api('/api/inbox/sync-all', { method: 'POST' });
      await get().loadMessages();
      await get().loadSummary();
      await get().loadEmailAccounts();
    } catch {
      // ignore
    } finally {
      set({ isLoading: false });
    }
  },

  // ── Compose Actions ──

  sendEmail: async (request) => {
    try {
      await api('/api/inbox/compose', { method: 'POST', body: JSON.stringify(request) });
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  },

  scheduleEmail: async (accountId, request, scheduledAt) => {
    const body = { scheduledAt, ...request, accountId };
    await api('/api/inbox/schedule', { method: 'POST', body: JSON.stringify(body) });
    await get().loadScheduledEmails();
  },

  loadScheduledEmails: async () => {
    try {
      const scheduled = await api<ScheduledEmail[]>('/api/inbox/scheduled');
      set({ scheduledEmails: scheduled });
    } catch {
      // ignore
    }
  },

    cancelScheduledEmail: async (id) => {
    await api(`/api/inbox/scheduled/${id}`, { method: 'DELETE' });
    await get().loadScheduledEmails();
  },

  // ── AI Actions ──

  summarizeMessage: async (messageId) => {
    try {
      const summary = await api<EmailAISummary>(`/api/inbox/messages/${messageId}/summarize`, { method: 'POST' });
      set((state) => ({ aiSummaries: { ...state.aiSummaries, [messageId]: summary } }));
      return summary;
    } catch {
      return null;
    }
  },

  generateSmartReplies: async (messageId, style) => {
    try {
      const replies = await api<SmartReplyOption[]>(`/api/inbox/messages/${messageId}/smart-replies`, {
        method: 'POST',
        body: JSON.stringify({ style }),
      });
      set((state) => ({ aiReplies: { ...state.aiReplies, [messageId]: replies } }));
      return replies;
    } catch {
      return [];
    }
  },

  classifyMessage: async (messageId) => {
    try {
      const classification = await api<EmailClassification>(`/api/inbox/messages/${messageId}/classify`, { method: 'POST' });
      set((state) => ({ aiTags: { ...state.aiTags, [messageId]: classification } }));
      return classification;
    } catch {
      return null;
    }
  },

  extractWritingStyle: async (accountId) => {
    try {
      return await api<WritingStyle>(`/api/inbox/accounts/${accountId}/style`);
    } catch {
      return null;
    }
  },

  translateMessage: async (messageId, targetLanguage) => {
    const result = await api<{ translated: string }>(`/api/inbox/messages/${messageId}/translate`, {
      method: 'POST',
      body: JSON.stringify({ targetLanguage }),
    });
    return result.translated || '';
  },

  parseThread: async (messageId) => {
    return await api<EmailThreadTurn[]>(`/api/inbox/messages/${messageId}/thread`);
  },

  getCachedSummary: (messageId) => {
    return get().aiSummaries[messageId] ?? null;
  },
}));