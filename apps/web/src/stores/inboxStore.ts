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
  TextGenerationParams,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { api } from '@/lib/api';
import { queryClient } from '@/lib/queryClient';
import { inboxKeys } from '@/lib/queries/inbox';
import { useChatStore } from './chatStore';
import { useModelStore } from './modelStore';
import { projectIdForCreate } from './projectScopeStore';

type InboxMessageMap = Record<string, InboxMessage[]>;

/**
 * The model + parameters the Inbox's AI calls should run on.
 *
 * The Inbox, Calendar and Chat panels share one text selection
 * (`modelStore.selectedModel/selectedProvider.text`) and one parameter set
 * (`chatStore.parameters`) — that is what the model pill edits and what the
 * server receives. Reading them here is what makes the pill functional rather
 * than decorative: a request with no selection keeps the server's own default.
 */
function aiSelection(): { modelId?: string; params: TextGenerationParams } {
  const modelId = useModelStore.getState().selectedModel.text;
  const params = useChatStore.getState().parameters;
  return { ...(modelId ? { modelId } : {}), params };
}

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
  /**
   * A message another panel asked the Inbox to open (the Calendar's "Open in
   * Inbox"). Consumed once the panel has selected it, so the request is spent
   * rather than re-applied on every visit.
   */
  pendingOpenMessageId: string | null;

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
  saveEmailAccount: (
    config: EmailAccountConfig,
    oauthSessionId?: string,
    calendarOAuthSessionId?: string,
  ) => Promise<void>;
  deleteEmailAccount: (accountId: string) => Promise<void>;
  testEmailConnection: (config: Partial<EmailAccountConfig>) => Promise<EmailConnectionTestResult>;
  // OAuth2 / Modern Auth (device-code sign-in)
  /** Sign in to a provider for mail, or for the calendar (`purpose: 'calendar'`). */
  startEmailSignIn: (
    provider: EmailOAuthProviderId,
    input: { clientId: string; clientSecret?: string; tenant?: EmailOAuthTenant; purpose?: 'calendar' },
  ) => Promise<EmailOAuthDeviceCodeChallenge>;
  /** Attach a completed calendar sign-in to an account. */
  connectCalendar: (accountId: string, calendarOAuthSessionId: string) => Promise<void>;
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
  /** Ask the Inbox to open one message (used by the Calendar's deep link). */
  requestOpenMessage: (messageId: string) => void;
  /** Spend the pending request once it has been honoured. */
  consumeOpenMessage: () => void;
  /** Fetch one message by id, for a deep link from another panel. */
  loadMessage: (messageId: string) => Promise<InboxMessage | null>;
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
  pendingOpenMessageId: null,

  requestOpenMessage: (pendingOpenMessageId) => set({ pendingOpenMessageId }),
  consumeOpenMessage: () => set({ pendingOpenMessageId: null }),

  loadMessage: async (messageId) => {
    try {
      return await api<InboxMessage>(`/api/inbox/messages/${messageId}`);
    } catch {
      return null;
    }
  },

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
    // Opening a message is exactly when the unread count changes, and the account
    // rail *and* the shell's Inbox badge read the summary — refresh it now rather
    // than leaving both showing the count from before the click.
    await get().loadSummary();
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
      // One copy of the counts for the whole app: the panel's rail reads the
      // store, the shell's badge reads this query.
      queryClient.setQueryData(inboxKeys.summary, summary);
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

  saveEmailAccount: async (config, oauthSessionId, calendarOAuthSessionId) => {
    await api('/api/inbox/accounts', {
      method: 'POST',
      body: JSON.stringify({
        ...config,
        // Only a **new** account is stamped: the modal reuses this call to save an edit, and an edit
        // must never move a mailbox into the project the user happens to be looking at.
        ...(config.id ? {} : { projectId: projectIdForCreate() }),
        ...(oauthSessionId ? { oauthSessionId } : {}),
        ...(calendarOAuthSessionId ? { calendarOAuthSessionId } : {}),
      }),
    });
    await get().loadEmailAccounts();
    // The Integrations panel reads the same list through its own query.
    void queryClient.invalidateQueries({ queryKey: inboxKeys.accounts });
  },

  deleteEmailAccount: async (accountId) => {
    await api(`/api/inbox/accounts/${accountId}`, { method: 'DELETE' });
    await get().loadEmailAccounts();
    void queryClient.invalidateQueries({ queryKey: inboxKeys.accounts });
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

  /**
   * Attach a completed calendar sign-in to an account.
   *
   * A second consent, not a second account: the calendar token is Graph-scoped and
   * the mail token is Exchange-scoped, so both are stored on the same account.
   */
  connectCalendar: async (accountId, calendarOAuthSessionId) => {
    await api(`/api/inbox/accounts/${accountId}`, {
      method: 'PUT',
      body: JSON.stringify({ calendarOAuthSessionId }),
    });
    await get().loadEmailAccounts();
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
      const summary = await api<EmailAISummary>(`/api/inbox/messages/${messageId}/summarize`, {
        method: 'POST',
        body: JSON.stringify(aiSelection()),
      });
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
        body: JSON.stringify({ style, ...aiSelection() }),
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
        body: JSON.stringify(aiSelection()),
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
        body: JSON.stringify({ targetLanguage, ...aiSelection() }),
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
