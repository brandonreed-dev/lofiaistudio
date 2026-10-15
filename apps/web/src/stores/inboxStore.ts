import { create } from 'zustand';
import { isEmailProvider } from '@lofiaistudio/shared';
import type {
  InboxMessage,
  InboxFolder,
  InboxSummary,
  EmailAccountConfig,
  EmailConnectionTestResult,
  EmailOAuthDeviceCodeChallenge,
  EmailOAuthDeviceCodePollResult,
  EmailOAuthProviderId,
  EmailOAuthTenant,
  EmailWatchStatus,
  ComposeEmailRequest,
  ScheduledEmail,
  EmailAISummary,
  EmailClassification,
  SmartReplyOption,
  WritingStyle,
  EmailThreadTurn,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

type InboxMessageMap = Record<string, InboxMessage[]>;

interface InboxState {
  emailAccounts: EmailAccountConfig[];
  messages: InboxMessageMap;
  selectedAccountId: string | null;
  folder: InboxFolder;
  /** AI smart view filter (null = no filter). Lives in the store so the sidebar and list stay decoupled. */
  smartView: 'needs-reply' | 'bills' | 'fyi' | null;
  /** All/Unread/Priority tab for the message list. */
  listTab: 'all' | 'unread' | 'priority';
  searchQuery: string;
  isLoading: boolean;
  summary: InboxSummary | null;
  scheduledEmails: ScheduledEmail[];
  syncStatus: Record<string, { syncing: boolean; lastResult?: string }>;
  /** Live-sync (IMAP IDLE) state per account, keyed by account id. */
  watchStatus: Record<string, EmailWatchStatus>;
  /** Why the last AI request failed, so the panel can say so out loud. */
  aiError: string | null;

  loadMessages: (accountId?: string, folder?: InboxFolder) => Promise<void>;
  setSelectedAccount: (accountId: string | null) => void;
  setFolder: (folder: InboxFolder) => void;
  setSmartView: (view: 'needs-reply' | 'bills' | 'fyi' | null) => void;
  setListTab: (tab: 'all' | 'unread' | 'priority') => void;
  setSearchQuery: (query: string) => void;
  markRead: (messageId: string, read: boolean) => Promise<void>;
  toggleStar: (messageId: string, starred: boolean) => Promise<void>;
  moveMessage: (messageId: string, folder: InboxFolder) => Promise<void>;
  loadSummary: () => Promise<void>;
  // Email sync actions
  loadEmailAccounts: () => Promise<void>;
  /** Live-sync phases (IDLE watch vs. polling) for the account rail. */
  loadWatchStatus: () => Promise<void>;
  saveEmailAccount: (config: EmailAccountConfig, oauthSessionId?: string) => Promise<void>;
  deleteEmailAccount: (accountId: string) => Promise<void>;
  testEmailConnection: (config: Partial<EmailAccountConfig>) => Promise<EmailConnectionTestResult>;
  // OAuth2 / Modern Auth (device-code sign-in)
  startEmailSignIn: (
    provider: EmailOAuthProviderId,
    input: { clientId: string; tenant?: EmailOAuthTenant },
  ) => Promise<EmailOAuthDeviceCodeChallenge>;
  pollEmailSignIn: (provider: EmailOAuthProviderId, sessionId: string) => Promise<EmailOAuthDeviceCodePollResult>;
  cancelEmailSignIn: (sessionId: string) => Promise<void>;
  syncAccount: (accountId: string) => Promise<{ added: number; updated: number; errors: string[] }>;
  syncAllAccounts: () => Promise<void>;
  // Compose actions
  sendEmail: (request: ComposeEmailRequest) => Promise<{ success: boolean; error?: string }>;
  scheduleEmail: (accountId: string, request: ComposeEmailRequest, scheduledAt: string) => Promise<void>;
  loadScheduledEmails: () => Promise<void>;
  /** Change the time (or wording) of a queued email that has not gone out. */
  updateScheduledEmail: (
    id: string,
    updates: { scheduledAt?: string; subject?: string; body?: string },
  ) => Promise<void>;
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
  emailAccounts: [],
  messages: {},
  selectedAccountId: null,
  folder: 'inbox',
  smartView: null,
  listTab: 'all',
  searchQuery: '',
  isLoading: false,
  summary: null,
  scheduledEmails: [],
  syncStatus: {},
  watchStatus: {},
  aiSummaries: {},
  aiReplies: {},
  aiTags: {},
  aiError: null,

  loadMessages: async (accountId, folder) => {
    set({ isLoading: true });
    try {
      const targetAccount = accountId ?? get().selectedAccountId;
      const targetFolder = folder ?? get().folder;
      const qs = new URLSearchParams();
      if (targetAccount) qs.set('accountId', targetAccount);
      // The Starred tab is served as a flag query by the server (there is no
      // Starred mailbox on most servers), so the folder is sent as-is.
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
  setFolder: (folder) => set({ folder, smartView: null }),
  setSmartView: (smartView) => set({ smartView }),
  setListTab: (listTab) => set({ listTab }),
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
        ]),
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
        ]),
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
          list.filter((m) => m.id !== messageId).map((m) => (m.id === messageId ? { ...m, folder } : m)),
        ]),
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
      set({ emailAccounts: accounts.filter((a) => isEmailProvider(a.provider)) });
    } catch {
      // ignore
    }
  },

  loadWatchStatus: async () => {
    try {
      const statuses = await api<EmailWatchStatus[]>('/api/inbox/watchers');
      set({
        watchStatus: Object.fromEntries(statuses.map((status) => [status.accountId, status])),
      });
    } catch {
      // No live state to show (older server, or the request failed): the panel
      // simply renders no live indicator instead of an error.
    }
  },

  saveEmailAccount: async (config, oauthSessionId) => {
    await api('/api/inbox/accounts', {
      method: 'POST',
      body: JSON.stringify(oauthSessionId ? { ...config, oauthSessionId } : config),
    });
    await get().loadEmailAccounts();
  },

  deleteEmailAccount: async (accountId) => {
    await api(`/api/inbox/accounts/${accountId}`, { method: 'DELETE' });
    await get().loadEmailAccounts();
  },

  testEmailConnection: async (config) => {
    try {
      return await api<EmailConnectionTestResult>('/api/inbox/accounts/test', {
        method: 'POST',
        body: JSON.stringify(config),
      });
    } catch (err) {
      const error = (err as Error).message;
      return { success: false, imap: { success: false, error }, smtp: null, hint: error };
    }
  },

  // ── OAuth2 / Modern Auth ──

  startEmailSignIn: async (provider, input) => {
    return await api<EmailOAuthDeviceCodeChallenge>(`/api/inbox/oauth/${provider}/device/start`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  pollEmailSignIn: async (provider, sessionId) => {
    return await api<EmailOAuthDeviceCodePollResult>(`/api/inbox/oauth/${provider}/device/poll`, {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  },

  cancelEmailSignIn: async (sessionId) => {
    try {
      await api(`/api/inbox/oauth/sessions/${sessionId}`, { method: 'DELETE' });
    } catch {
      // The session may already have expired server-side; nothing to undo.
    }
  },

  syncAccount: async (accountId) => {
    set((state) => ({ syncStatus: { ...state.syncStatus, [accountId]: { syncing: true } } }));
    try {
      const result = await api<{ added: number; updated: number; errors: string[] }>(
        `/api/inbox/accounts/${accountId}/sync`,
        { method: 'POST' },
      );
      // A sync that returned errors must not masquerade as "+0 new, ~0 updated".
      const lastResult =
        result.errors.length > 0 ? result.errors[0] : `+${result.added} new, ~${result.updated} updated`;
      set((state) => ({
        syncStatus: { ...state.syncStatus, [accountId]: { syncing: false, ...defined('lastResult', lastResult) } },
      }));
      await get().loadMessages();
      await get().loadSummary();
      await get().loadEmailAccounts();
      return result;
    } catch (err) {
      set((state) => ({
        syncStatus: {
          ...state.syncStatus,
          [accountId]: { syncing: false, lastResult: (err as Error).message || 'Sync failed' },
        },
      }));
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

  updateScheduledEmail: async (id, updates) => {
    await api(`/api/inbox/scheduled/${id}`, { method: 'PUT', body: JSON.stringify(updates) });
    await get().loadScheduledEmails();
  },

  cancelScheduledEmail: async (id) => {
    await api(`/api/inbox/scheduled/${id}`, { method: 'DELETE' });
    await get().loadScheduledEmails();
  },

  // ── AI Actions ──

  summarizeMessage: async (messageId) => {
    try {
      const summary = await api<EmailAISummary>(`/api/inbox/messages/${messageId}/summarize`, { method: 'POST' });
      set((state) => ({ aiSummaries: { ...state.aiSummaries, [messageId]: summary }, aiError: null }));
      return summary;
    } catch (err) {
      // Reported instead of swallowed: a silent `null` made "no model is
      // configured" look exactly like an empty summary.
      set({ aiError: (err as Error).message || 'The AI request failed.' });
      return null;
    }
  },

  generateSmartReplies: async (messageId, style) => {
    try {
      const replies = await api<SmartReplyOption[]>(`/api/inbox/messages/${messageId}/smart-replies`, {
        method: 'POST',
        body: JSON.stringify({ style }),
      });
      set((state) => ({ aiReplies: { ...state.aiReplies, [messageId]: replies }, aiError: null }));
      return replies;
    } catch (err) {
      set({ aiError: (err as Error).message || 'The AI request failed.' });
      return [];
    }
  },

  classifyMessage: async (messageId) => {
    try {
      const classification = await api<EmailClassification>(`/api/inbox/messages/${messageId}/classify`, {
        method: 'POST',
      });
      set((state) => ({ aiTags: { ...state.aiTags, [messageId]: classification }, aiError: null }));
      return classification;
    } catch (err) {
      set({ aiError: (err as Error).message || 'The AI request failed.' });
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
    try {
      const result = await api<{ translated: string }>(`/api/inbox/messages/${messageId}/translate`, {
        method: 'POST',
        body: JSON.stringify({ targetLanguage }),
      });
      set({ aiError: null });
      return result.translated || '';
    } catch (err) {
      set({ aiError: (err as Error).message || 'The AI request failed.' });
      return '';
    }
  },

  parseThread: async (messageId) => {
    return await api<EmailThreadTurn[]>(`/api/inbox/messages/${messageId}/thread`);
  },

  getCachedSummary: (messageId) => {
    return get().aiSummaries[messageId] ?? null;
  },
}));
