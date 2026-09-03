import { useAppDialog } from '@/components/ui/dialog';
import { EmptyState, LoadingState } from '@/components/ui/feedback';
import { useEffect, useMemo, useState } from 'react';
import { useInboxStore } from '@/stores/inboxStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import type { ComposeEmailRequest, InboxFolder, EmailAccountConfig } from '@lofiaistudio/shared';
import { Mail, MessageSquare, Rss, RefreshCw, Star, Search, Inbox, Send, FileText, Trash2, Archive, Plus, Download, Brain, Lightbulb, Bot, Reply, Clock } from 'lucide-react';
import { EmailAccountModal } from './EmailAccountModal';
import { MessagePreview } from './MessagePreview';
import { ComposeEmailModal } from './ComposeEmailModal';

const PROVIDER_META: Record<string, { icon: typeof Mail; label: string; color: string }> = {
  email: { icon: Mail, label: 'Email', color: '#6366f1' },
  gmail: { icon: Mail, label: 'Gmail', color: '#ea4335' },
  'apple-mail': { icon: Mail, label: 'Apple Mail', color: '#a2aaad' },
  reddit: { icon: Rss, label: 'Reddit', color: '#ff4500' },
  x: { icon: MessageSquare, label: 'X', color: '#1da1f2' },
  youtube: { icon: MessageSquare, label: 'YouTube', color: '#ff0000' },
  slack: { icon: MessageSquare, label: 'Slack', color: '#4a154b' },
  discord: { icon: MessageSquare, label: 'Discord', color: '#5865f2' },
  telegram: { icon: MessageSquare, label: 'Telegram', color: '#26a5e4' },
};

const FOLDER_META: Record<string, { icon: typeof Inbox; label: string }> = {
  inbox: { icon: Inbox, label: 'Inbox' },
  sent: { icon: Send, label: 'Sent' },
  drafts: { icon: FileText, label: 'Drafts' },
  starred: { icon: Star, label: 'Starred' },
  archive: { icon: Archive, label: 'Archive' },
  trash: { icon: Trash2, label: 'Trash' },
};

function messageTags(message: { aiTags?: string[] | string }): string[] {
  if (!message.aiTags) return [];
  if (Array.isArray(message.aiTags)) return message.aiTags;
  try {
    const parsed = JSON.parse(message.aiTags);
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : [];
  } catch {
    return [];
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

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
  }, [loadAccounts, loadEmailAccounts, loadSummary, loadScheduledEmails]);

  useEffect(() => {
    loadMessages();
  }, [selectedAccountId, folder, loadMessages]);

  const handleSaveAccount = async (config: EmailAccountConfig) => {
    await saveEmailAccount(config);
    // Auto-sync after saving
    const accounts = useInboxStore.getState().emailAccounts;
    const saved = accounts.find((a) => a.email === config.email);
    if (saved?.id) await syncAccount(saved.id);
  };

  const visibleMessages = useMemo(() => {
    const list = selectedAccountId ? messages[selectedAccountId] ?? [] : messages['all'] ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => {
      const hay = [m.from, m.subject, m.snippet, m.body].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [messages, selectedAccountId, searchQuery]);

  const selectedMessage = useMemo(
    () => visibleMessages.find((m) => m.id === selectedMessageId) ?? null,
    [visibleMessages, selectedMessageId]
  );

  const replyToMessage = useMemo(
    () => visibleMessages.find((m) => m.id === replyToMessageId) ?? null,
    [replyToMessageId, visibleMessages]
  );

  const unreadForAccount = (accountId?: string) =>
    (accountId ? messages[accountId] ?? [] : messages['all'] ?? []).filter((m) => !m.read).length;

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
            }}
            className="orch-btn"
            title="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      <div className="orch-grid orch-grid-3-1">
        {/* Sidebar */}
        <div className="orch-card">
          <div className="orch-card-header">
            <div className="orch-card-title">Folders</div>
          </div>
          <div className="orch-list">
            {Object.entries(FOLDER_META).map(([key, meta]) => {
              const Icon = meta.icon;
              const count = key === 'inbox' ? summary?.totalUnread ?? 0 : undefined;
              return (
                <button
                  key={key}
                  onClick={() => setFolder(key as InboxFolder)}
                  className={`orch-row w-full${folder === key ? ' active' : ''}`}
                >
                  <div className="orch-row-icon"><Icon size={14} /></div>
                  <div className="orch-row-main">
                    <div className="orch-row-title">{meta.label}</div>
                  </div>
                  {typeof count === 'number' && count > 0 && (
                    <span className="orch-chip blue">{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="orch-card-header" style={{ borderBottom: 'none' }}>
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
              <span className="orch-chip blue">{summary?.totalUnread ?? 0}</span>
            </button>
            {emailAccounts.map((account) => {
              const status = syncStatus[account.id];
              const isSyncing = status?.syncing;
              return (
                <div key={account.id} className={`orch-row w-full${selectedAccountId === account.id ? ' active' : ''}`} onClick={() => setSelectedAccount(account.id)}>
                  <span className="w-2 h-2 rounded-full" style={{ background: account.status === 'connected' ? '#22c55e' : '#ef4444', marginRight: 8 }} />
                  <div className="orch-row-main" style={{ flex: 1 }}>
                    <div className="orch-row-title">{account.label || account.email}</div>
                    {status?.lastResult && <div className="text-[10px] text-[var(--text-3)]">{status.lastResult}</div>}
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); syncAccount(account.id); }}
                    disabled={isSyncing}
                    className="orch-btn xs ghost"
                    title="Sync"
                  >
                    <RefreshCw size={10} className={isSyncing ? 'spin' : ''} />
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
            <div className="orch-list" style={{ maxHeight: 500, overflowY: 'auto' }}>
              {isLoading ? (
                <LoadingState />
              ) : visibleMessages.length === 0 ? (
                <EmptyState title="No messages." />
              ) : (
                visibleMessages.map((message) => {
                  const account = accounts.find((a) => a.id === message.accountId);
                  const meta = account ? PROVIDER_META[account.provider] : PROVIDER_META['email'];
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
