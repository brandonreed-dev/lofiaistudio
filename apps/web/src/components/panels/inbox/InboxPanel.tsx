import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, RefreshCw, Send } from 'lucide-react';
import type { ComposeEmailRequest, EmailAccountConfig, InboxMessage } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { useInboxStore } from '@/stores/inboxStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ComposeEmailModal } from './ComposeEmailModal';
import { EmailAccountModal } from './EmailAccountModal';
import { useInboxHotkeys } from './hooks/useInboxHotkeys';
import { AccountRail } from './parts/AccountRail';
import { MessageDetail } from './parts/MessageDetail';
import { MessageList } from './parts/MessageList';
import { ScheduledEmails } from './parts/ScheduledEmails';
import { FOLDER_META, FOLDER_ORDER, filterMessages, unreadForAccount } from './inboxHelpers';

/**
 * Inbox panel root.
 *
 * Deliberately thin (see `docs/panel-refactor-pattern.md`): the accounts rail,
 * the message list, the reading pane and the scheduled list each subscribe to
 * the store themselves, and only genuinely cross-component state stays here —
 * the selected message, the two modals, and the folder/account selection several
 * parts read.
 */
export function InboxPanel() {
  const emailAccounts = useInboxStore((state) => state.emailAccounts);
  const messages = useInboxStore((state) => state.messages);
  const selectedAccountId = useInboxStore((state) => state.selectedAccountId);
  const folder = useInboxStore((state) => state.folder);
  const searchQuery = useInboxStore((state) => state.searchQuery);
  const summary = useInboxStore((state) => state.summary);
  const loadEmailAccounts = useInboxStore((state) => state.loadEmailAccounts);
  const loadSummary = useInboxStore((state) => state.loadSummary);
  const loadScheduledEmails = useInboxStore((state) => state.loadScheduledEmails);
  const loadWatchStatus = useInboxStore((state) => state.loadWatchStatus);
  const saveEmailAccount = useInboxStore((state) => state.saveEmailAccount);
  const deleteEmailAccount = useInboxStore((state) => state.deleteEmailAccount);
  const syncAccount = useInboxStore((state) => state.syncAccount);
  const syncAllAccounts = useInboxStore((state) => state.syncAllAccounts);
  const sendEmail = useInboxStore((state) => state.sendEmail);
  const scheduleEmail = useInboxStore((state) => state.scheduleEmail);
  const setFolder = useInboxStore((state) => state.setFolder);
  const markRead = useInboxStore((state) => state.markRead);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();

  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [replyToMessageId, setReplyToMessageId] = useState<string | null>(null);
  /** `account` is the one being edited; null means "connect a new account". */
  const [accountModal, setAccountModal] = useState<{ open: boolean; account: EmailAccountConfig | null }>({
    open: false,
    account: null,
  });

  useEffect(() => {
    void loadEmailAccounts();
    void loadSummary();
    void loadScheduledEmails();
    void loadWatchStatus();
  }, [loadEmailAccounts, loadSummary, loadScheduledEmails, loadWatchStatus]);

  const visibleMessages = useMemo(() => {
    const loaded = selectedAccountId ? messages[selectedAccountId] ?? [] : messages['all'] ?? [];
    return filterMessages(loaded, searchQuery);
  }, [messages, searchQuery, selectedAccountId]);

  const selectedMessage = useMemo(
    () => visibleMessages.find((message) => message.id === selectedMessageId) ?? null,
    [visibleMessages, selectedMessageId]
  );

  const replyToMessage = useMemo(
    () => visibleMessages.find((message) => message.id === replyToMessageId) ?? null,
    [replyToMessageId, visibleMessages]
  );

  /** Opening a message marks it read — in the mailbox as well as locally. */
  const selectMessage = useCallback(
    (message: InboxMessage) => {
      setSelectedMessageId(message.id);
      if (!message.read) void markRead(message.id, true);
    },
    [markRead]
  );

  const openCompose = () => {
    setReplyToMessageId(null);
    setShowComposeModal(true);
  };

  const openReply = (message: InboxMessage) => {
    setReplyToMessageId(message.id);
    setShowComposeModal(true);
  };

  const handleSaveAccount = async (config: EmailAccountConfig, oauthSessionId?: string) => {
    await saveEmailAccount(config, oauthSessionId);
    const saved = useInboxStore
      .getState()
      .emailAccounts.find((account) => account.id === config.id || account.email === config.email);
    // Fetch the mailbox straight away; an edited account reconnects with it.
    if (saved?.id) await syncAccount(saved.id);
    pushToast(config.id ? 'Account updated' : 'Account connected');
  };

  const handleDeleteAccount = async (account: EmailAccountConfig) => {
    const confirmed = await dialog.confirm({
      title: 'Remove account',
      message: `Stop syncing ${account.label || account.email}? Messages already downloaded stay in the local inbox.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!confirmed) return;
    await deleteEmailAccount(account.id);
    pushToast('Account removed');
  };

  const handleSendEmail = async (request: ComposeEmailRequest) => {
    const result = await sendEmail(request);
    if (result.success) {
      pushToast('Email sent');
      await loadSummary();
    }
    return result;
  };

  const handleScheduleEmail = async (accountId: string, request: ComposeEmailRequest, scheduledAt: string) => {
    await scheduleEmail(accountId, request, scheduledAt);
    pushToast('Email scheduled');
  };

  const closeCompose = () => {
    setShowComposeModal(false);
    setReplyToMessageId(null);
  };

  const closeAccountModal = () => setAccountModal({ open: false, account: null });

  useInboxHotkeys({
    onCompose: openCompose,
    onRefresh: () => void syncAllAccounts(),
    messages: visibleMessages,
    selectedMessageId,
    onSelectMessage: selectMessage,
    onFolder: setFolder,
    onEscape: () => {
      if (showComposeModal) closeCompose();
      else if (accountModal.open) closeAccountModal();
      else setSelectedMessageId(null);
    },
  });

  return (
    <div className="orch-view">
      <div className="orch-view-header">
        <div>
          <h1 className="orch-view-title">Inbox</h1>
          <p className="orch-view-subtitle">Messages from your connected email accounts.</p>
        </div>
        <div className="orch-view-actions">
          <button onClick={openCompose} className="orch-btn primary" title="Compose">
            <Send size={14} />Compose
          </button>
          <button onClick={() => setAccountModal({ open: true, account: null })} className="orch-btn" title="Connect Email Account">
            <Plus size={14} />
          </button>
          <button onClick={() => void syncAllAccounts()} className="orch-btn" title="Sync All Accounts">
            <Download size={14} />
          </button>
          <button
            onClick={() => {
              void loadEmailAccounts();
              void loadSummary();
              void loadWatchStatus();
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
          // Starred is a flag query, so its badge would be a different fetch;
          // the inbox count is the one the summary already carries.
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
        <div>
          <AccountRail
            onEditAccount={(account) => setAccountModal({ open: true, account })}
            onDeleteAccount={(account) => void handleDeleteAccount(account)}
          />
          <ScheduledEmails onFeedback={pushToast} />
        </div>

        <div className="orch-grid orch-grid-2-1">
          <MessageList selectedMessageId={selectedMessageId} onSelect={selectMessage} />
          <MessageDetail message={selectedMessage} onReply={openReply} onFeedback={pushToast} />
        </div>
      </div>

      {/* Remounting on reactivation gives the modal the account it was opened
          for, which is how the same form both adds and repairs accounts. */}
      <EmailAccountModal
        key={`${accountModal.account?.id ?? 'new'}-${accountModal.open ? 'open' : 'closed'}`}
        isOpen={accountModal.open}
        initialConfig={accountModal.account ?? undefined}
        onClose={closeAccountModal}
        onSave={handleSaveAccount}
      />
      {dialog.dialog}
      <ComposeEmailModal
        isOpen={showComposeModal}
        accounts={emailAccounts}
        defaultAccountId={emailAccounts.some((account) => account.id === selectedAccountId) ? selectedAccountId : null}
        replyTo={replyToMessage}
        onClose={closeCompose}
        onSend={handleSendEmail}
        onSchedule={handleScheduleEmail}
      />
    </div>
  );
}
