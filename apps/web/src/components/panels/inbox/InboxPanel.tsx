import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, LoadingState } from '@/components/ui/feedback';
import { useEffect, useMemo, useState } from 'react';
import { useInboxStore } from '@/stores/inboxStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ComposeEmailRequest, EmailAccountConfig } from '@lofiaistudio/shared';
import { Mail, RefreshCw, Star, Search, Archive, Trash2, Plus, Download, Brain, Lightbulb, Bot, Reply, Clock, Send } from 'lucide-react';
import { EmailAccountModal } from './EmailAccountModal';
import { MessagePreview } from './MessagePreview';
import { ComposeEmailModal } from './ComposeEmailModal';
import {
  FOLDER_META,
  FOLDER_ORDER,
  accountStatusMeta,
  filterMessages,
  isEditableTarget,
  messageTags,
  resolveProviderMeta,
  unreadCount,
  unreadForAccount,
} from './inboxHelpers';

export function InboxPanel() {
  const {
    accounts,
    emailAccounts,
    messages,
    selectedAccountId,
    folder,
    searchQuery,
    isLoading,
    summary,
    syncStatus,
    loadAccounts,
    loadMessages,
    loadEmailAccounts,
    saveEmailAccount,
    deleteEmailAccount,
    syncAccount,
    syncAllAccounts,
    sendEmail,
    scheduleEmail,
    loadScheduledEmails,
    cancelScheduledEmail,
    setSelectedAccount,
    setFolder,
    setSearchQuery,
    markRead,
    toggleStar,
    moveMessage,
    loadSummary,
    summarizeMessage,
    generateSmartReplies,
    translateMessage,
    parseThread,
    getCachedSummary,
    aiTags,
    scheduledEmails,
    watchStatus,
    loadWatchStatus,
  } = useInboxStore();
  const pushToast = useOrchestrationStore((state) => state.pushToast);

  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [replyToMessageId, setReplyToMessageId] = useState<string | null>(null);
  const dialog = useAppDialog();

  useEffect(() => {
    loadAccounts();
    loadEmailAccounts();
    loadSummary();
    loadScheduledEmails();
    loadWatchStatus();
  }, [loadAccounts, loadEmailAccounts, loadSummary, loadScheduledEmails, loadWatchStatus]);

  useEffect(() => {
    loadMessages();
  }, [selectedAccountId, folder, loadMessages]);

  const handleSaveAccount = async (config: EmailAccountConfig, oauthSessionId?: string) => {
    await saveEmailAccount(config, oauthSessionId);
    // Auto-sync after saving
    const accounts = useInboxStore.getState().emailAccounts;
    const saved = accounts.find((a) => a.email === config.email);
    if (saved?.id) await syncAccount(saved.id);
  };

  const loadedMessages = useMemo(
    () => (selectedAccountId ? messages[selectedAccountId] ?? [] : messages['all'] ?? []),
    [messages, selectedAccountId]
  );

  const visibleMessages = useMemo(
    () => filterMessages(loadedMessages, searchQuery),
    [loadedMessages, searchQuery]
  );

  const selectedMessage = useMemo(
    () => visibleMessages.find((m) => m.id === selectedMessageId) ?? null,
    [visibleMessages, selectedMessageId]
  );

  const replyToMessage = useMemo(
    () => visibleMessages.find((m) => m.id === replyToMessageId) ?? null,
    [replyToMessageId, visibleMessages]
  );

  const allUnread = summary ? summary.totalUnread : unreadCount(loadedMessages);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === 'c') {
        event.preventDefault();
        setReplyToMessageId(null);
        setShowComposeModal(true);
        return;
      }

      if (event.key === 'r') {
        event.preventDefault();
        void syncAllAccounts();
        return;
      }

      if ((event.key === 'j' || event.key === 'ArrowDown' || event.key === 'k' || event.key === 'ArrowUp') && visibleMessages.length > 0) {
        event.preventDefault();
        const direction = event.key === 'j' || event.key === 'ArrowDown' ? 1 : -1;
        const current = visibleMessages.findIndex((message) => message.id === selectedMessageId);
        const nextIndex = current === -1 ? 0 : Math.min(visibleMessages.length - 1, Math.max(0, current + direction));
        const next = visibleMessages[nextIndex];
        if (next) {
          setSelectedMessageId(next.id);
          if (!next.read) void markRead(next.id, true);
        }
        return;
      }

      if (event.key === 'Escape') {
        if (showComposeModal) {
          setShowComposeModal(false);
          setReplyToMessageId(null);
        } else {
          setSelectedMessageId(null);
        }
      }
    };

    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [markRead, selectedMessageId, showComposeModal, syncAllAccounts, visibleMessages]);

  const openCompose = () => {
    setReplyToMessageId(null);
    setShowComposeModal(true);
  };

  const openReply = () => {
    if (!selectedMessage) return;
    setReplyToMessageId(selectedMessage.id);
    setShowComposeModal(true);
  };

  const handleSendEmail = async (request: ComposeEmailRequest) => {
    const result = await sendEmail(request);
    if (result.success) {
      pushToast('Email sent');
      await loadMessages();
      await loadSummary();
    }
    return result;
  };

  const handleScheduleEmail = async (accountId: string, request: ComposeEmailRequest, scheduledAt: string) => {
    await scheduleEmail(accountId, request, scheduledAt);
    pushToast('Email scheduled');
  };

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Inbox</h1>
          <p className="orch-view-subtitle">Messages from connected email, chat, and social providers.</p>
        </div>
        <div className="orch-view-actions">
          <button
            onClick={openCompose}
            className="orch-btn primary"
            title="Compose"
          >
            <Send size={14} />Compose
          </button>
          <button
            onClick={() => setShowAccountModal(true)}
            className="orch-btn"
            title="Connect Email Account"
          >
            <Plus size={14} />
          </button>
          <button
            onClick={() => syncAllAccounts()}
            className="orch-btn"
            title="Sync All Accounts"
          >
            <Download size={14} />
          </button>
          <button
            onClick={() => {
              loadAccounts();
              loadEmailAccounts();
              loadSummary();
              loadWatchStatus();
            }}
            className="orch-btn"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Folders render side by side above the message area. */}
      <div className="orch-folder-strip" data-testid="folder-strip">
        {FOLDER_ORDER.map((key) => {
          const FolderIcon = FOLDER_META[key].icon;
          const count = key === 'inbox' ? unreadForAccount(summary, selectedAccountId) : 0;
          return (
            <button
              key={key}
              onClick={() => setFolder(key)}
              aria-pressed={folder === key}
              className={`orch-folder-tab${folder === key ? ' active' : ''}`}
            >
              <FolderIcon size={14} />
              <span>{FOLDER_META[key].label}</span>
              {count > 0 && <span className="count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="orch-grid orch-grid-inbox">
        {/* Accounts rail */}
        <div className="orch-card">
          <div className="orch-card-header">
            <div className="orch-card-title" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-3)' }}>Email Accounts</div>
            <button onClick={() => setShowAccountModal(true)} className="orch-btn xs ghost" title="Add account"><Plus size={12} /></button>
          </div>
          <div className="orch-list">
            <button
              onClick={() => setSelectedAccount(null)}
              className={`orch-row w-full${selectedAccountId === null ? ' active' : ''}`}
            >
              <Mail size={14} />
              <div className="orch-row-main">All</div>
              {allUnread > 0 && <span className="orch-chip blue">{allUnread}</span>}
            </button>
            {emailAccounts.map((account) => {
              const status = syncStatus[account.id];
              const statusMeta = accountStatusMeta(account, status);
              const unread = unreadForAccount(summary, account.id);
              const watch = watchStatus[account.id];
              return (
                <div
                  key={account.id}
                  className={`orch-row w-full${selectedAccountId === account.id ? ' active' : ''}`}
                  onClick={() => setSelectedAccount(account.id)}
                  title={statusMeta.title}
                >
                  <span className="w-2 h-2 rounded-full" style={{ background: statusMeta.dotColor, marginRight: 8 }} data-tone={statusMeta.tone} />
                  <div className="orch-row-main" style={{ flex: 1 }}>
                    <div className="orch-row-title">
                      {account.label || account.email}
                      {unread > 0 && <span className="orch-chip blue">{unread}</span>}
                      {watch?.phase === 'watching' && (
                        <span
                          className="orch-chip green"
                          data-testid="watch-live"
                          title={`Live: watching ${watch.mailbox ?? 'INBOX'}${watch.lastMailAt ? ` — last mail ${new Date(watch.lastMailAt).toLocaleTimeString()}` : ''}`}
                          style={{ fontSize: 9, height: 14, padding: '0 5px' }}
                        >
                          Live
                        </span>
                      )}
                      {watch?.phase === 'retrying' && (
                        <span
                          className="orch-chip amber"
                          data-testid="watch-retrying"
                          title={`Live updates reconnecting (attempt ${watch.attempts})${watch.lastError ? `: ${watch.lastError}` : ''}`}
                          style={{ fontSize: 9, height: 14, padding: '0 5px' }}
                        >
                          Reconnecting
                        </span>
                      )}
                    </div>
                    {statusMeta.detail && <div className="text-[10px] text-[var(--text-3)]">{statusMeta.detail}</div>}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); syncAccount(account.id); }}
                    disabled={status?.syncing}
                    className="orch-btn xs ghost"
                    title="Sync"
                  >
                    <RefreshCw size={10} className={status?.syncing ? 'spin' : ''} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteEmailAccount(account.id); }}
                    className="orch-btn xs ghost"
                    title="Remove"
                  >
                    <Trash2 size={10} className="text-red-400" />
                  </button>
                </div>
              );
            })}
            {emailAccounts.length === 0 && (
              <div className="p-3 text-center text-xs text-[var(--text-3)]">
                No email accounts connected.<br />
                <button onClick={() => setShowAccountModal(true)} className="text-[var(--accent)] underline mt-1">Connect one to get started</button>
              </div>
            )}
          </div>

          <div className="orch-card-header" style={{ borderBottom: 'none' }}>
            <div className="orch-card-title" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px', color: 'var(--text-3)' }}>Scheduled</div>
            <span className="orch-chip blue">{scheduledEmails.filter((email) => email.status === 'pending').length}</span>
          </div>
          <div className="orch-list">
            {scheduledEmails.filter((email) => email.status === 'pending').slice(0, 3).map((email) => (
              <div key={email.id} className="orch-row w-full">
                <Clock size={14} />
                <div className="orch-row-main" style={{ minWidth: 0 }}>
                  <div className="orch-row-title">{email.composeRequest.subject || '(no subject)'}</div>
                  <div className="orch-row-sub">{new Date(email.scheduledAt).toLocaleString()}</div>
                </div>
                <button
                  onClick={() => {
                    void cancelScheduledEmail(email.id).then(() => pushToast('Scheduled email canceled'));
                  }}
                  className="orch-btn xs ghost"
                  title="Cancel scheduled email"
                >
                  <Trash2 size={10} />
                </button>
              </div>
            ))}
            {scheduledEmails.filter((email) => email.status === 'pending').length === 0 && (
              <div className="p-3 text-center text-xs text-[var(--text-3)]">No scheduled emails.</div>
            )}
          </div>
        </div>

        {/* Message list + detail */}
        <div className="orch-grid orch-grid-2-1">
          <div className="orch-card">
            <div className="orch-filter" style={{ padding: '8px 16px', borderBottom: '1px solid var(--border-c)' }}>
              <Search size={14} style={{ marginRight: 6 }} />
              <input
                className="orch-input"
                placeholder="Search messages..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ flex: 1 }}
              />
            </div>
            <div className="orch-list orch-inbox-messages">
              {isLoading ? (
                <LoadingState />
              ) : visibleMessages.length === 0 ? (
                <EmptyState title="No messages." />
              ) : (
                visibleMessages.map((message) => {
                  const account =
                    emailAccounts.find((a) => a.id === message.accountId) ??
                    accounts.find((a) => a.id === message.accountId);
                  const meta = resolveProviderMeta(account?.provider);
                  return (
                    <div
                      key={message.id}
                      onClick={() => {
                        setSelectedMessageId(message.id);
                        if (!message.read) markRead(message.id, true);
                      }}
                      className={`orch-row${selectedMessageId === message.id ? ' active' : ''}${!message.read ? ' unread' : ''}`}
                    >
                      <div className="orch-row-icon">
                        <span className="w-2 h-2 rounded-full" style={{ background: meta.color }} />
                      </div>
                                            <div className="orch-row-main">
                        <div className="orch-row-title">{message.from}</div>
                        <div className="orch-row-sub">{message.subject}</div>
                        <div className="orch-row-sub" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                          {message.snippet ?? message.body}
                        <span style={{ float: 'right', fontSize: 10, color: 'var(--text-3)' }}>
                            {new Date(message.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {messageTags(message).length > 0 && (
                          <div style={{ marginTop: 4 }}>
                            {messageTags(message).map((tag: string) => (
                              <span key={tag} className="orch-chip blue" style={{ fontSize: 10, height: '16px', padding: '0 6px' }}>{tag}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="orch-card">
            <div className="orch-card-header">
              <div className="orch-card-title">
                {selectedMessage ? selectedMessage.subject : 'No message selected'}
              </div>
              {selectedMessage && (
                <div className="flex gap-1">
                  <button
                    className="orch-btn xs ghost"
                    onClick={openReply}
                    title="Reply"
                  >
                    <Reply size={14} />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={() => toggleStar(selectedMessage.id, !selectedMessage.starred)}
                    title={selectedMessage.starred ? 'Unstar' : 'Star'}
                  >
                    <Star size={14} className={selectedMessage.starred ? 'text-yellow-400' : ''} />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={() => moveMessage(selectedMessage.id, 'archive')}
                    title="Archive"
                  >
                    <Archive size={14} />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={() => moveMessage(selectedMessage.id, 'trash')}
                    title="Trash"
                  >
                    <Trash2 size={14} className="text-red-400" />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={async () => {
                      const cached = getCachedSummary(selectedMessage!.id);
                      const summary = cached ?? await summarizeMessage(selectedMessage!.id);
                      if (!summary) {
                        pushToast('Could not summarize this message');
                        return;
                      }
                      const sections: string[] = [];
                      if (summary.bullets.length) sections.push(...summary.bullets.map((b) => `• ${b}`));
                      if (summary.actionItems.length) sections.push('\nAction items:\n' + summary.actionItems.map((a) => `• ${a}`).join('\n'));
                      if (summary.deadlines.length) sections.push('\nDeadlines:\n' + summary.deadlines.map((d) => `• ${d}`).join('\n'));
                      await dialog.info({ title: 'AI Summary', message: sections.join('\n') || 'No summary available.' });
                    }}
                    title="AI Summarize"
                  >
                    <Brain size={14} />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={async () => {
                      const replies = await generateSmartReplies(selectedMessage!.id);
                      if (replies.length === 0) {
                        pushToast('No reply suggestions available');
                        return;
                      }
                      const list = replies.map((r: { tone: string; text: string }, i: number) => `${i + 1}. [${r.tone}] ${r.text}`).join('\n');
                      const choice = await dialog.prompt({
                        title: 'AI Smart Replies',
                        message: list,
                        placeholder: 'Enter the number to copy',
                        confirmLabel: 'Copy',
                      });
                      const index = Number(choice) - 1;
                      if (choice && !isNaN(index) && replies[index]) {
                        await navigator.clipboard.writeText((replies[index] as { text: string }).text);
                        pushToast('Reply copied');
                      }
                    }}
                    title="AI Smart Replies"
                  >
                    <Lightbulb size={14} />
                  </button>
                  <button
                    className="orch-btn xs ghost"
                    onClick={async () => {
                      const lang = await dialog.prompt({
                        title: 'AI Translate',
                        message: 'Translate this message to:',
                        defaultValue: 'Spanish',
                        confirmLabel: 'Translate',
                      });
                      if (lang && selectedMessage) {
                        const translated = await translateMessage(selectedMessage.id, lang);
                        await dialog.info({ title: `Translation (${lang})`, message: translated || 'No translation available.' });
                      }
                    }}
                    title="AI Translate"
                  >
                    <Bot size={14} />
                  </button>
                </div>
              )}
            </div>
            <div className="orch-card-body">
              {selectedMessage ? (
                <MessagePreview
                  message={selectedMessage}
                  cachedSummary={getCachedSummary(selectedMessage.id)}
                  cachedTags={aiTags[selectedMessage.id]}
                  parseThread={parseThread}
                />
              ) : (
                <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
                  <Mail size={32} style={{ opacity: 0.2, marginBottom: 12 }} />
                  <p>Select a message to preview</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Email Account Modal */}
      <EmailAccountModal
        isOpen={showAccountModal}
        onClose={() => setShowAccountModal(false)}
        onSave={handleSaveAccount}
      />
      {dialog.dialog}
      <ComposeEmailModal
        isOpen={showComposeModal}
        accounts={emailAccounts}
        defaultAccountId={emailAccounts.some((account) => account.id === selectedAccountId) ? selectedAccountId : null}
        replyTo={replyToMessage}
        onClose={() => {
          setShowComposeModal(false);
          setReplyToMessageId(null);
        }}
        onSend={handleSendEmail}
        onSchedule={handleScheduleEmail}
      />
    </div>
  );
}
