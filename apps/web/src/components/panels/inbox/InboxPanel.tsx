import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PenLine, RefreshCw, Search } from 'lucide-react';
import type { ComposeEmailRequest, EmailAccountConfig, InboxMessage } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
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
import { filterByListTab, filterBySmartView, filterMessages } from './inboxHelpers';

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
  const searchQuery = useInboxStore((state) => state.searchQuery);
  const setSearchQuery = useInboxStore((state) => state.setSearchQuery);
  const smartView = useInboxStore((state) => state.smartView);
  const listTab = useInboxStore((state) => state.listTab);
  const aiTags = useInboxStore((state) => state.aiTags);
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
  const moveMessage = useInboxStore((state) => state.moveMessage);
  const syncing = useInboxStore((state) => Object.values(state.syncStatus).some((s) => s.syncing));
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadEmailAccounts();
    void loadSummary();
    void loadScheduledEmails();
    void loadWatchStatus();
  }, [loadEmailAccounts, loadSummary, loadScheduledEmails, loadWatchStatus]);

  const visibleMessages = useMemo(() => {
    const loaded = selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? []);
    const scoped = filterBySmartView(loaded, smartView, aiTags);
    return filterByListTab(filterMessages(scoped, searchQuery), listTab, aiTags);
  }, [aiTags, listTab, messages, searchQuery, selectedAccountId, smartView]);

  const selectedMessage = useMemo(
    () => visibleMessages.find((message) => message.id === selectedMessageId) ?? null,
    [visibleMessages, selectedMessageId],
  );

  const replyToMessage = useMemo(
    () => visibleMessages.find((message) => message.id === replyToMessageId) ?? null,
    [replyToMessageId, visibleMessages],
  );

  /** Opening a message marks it read — in the mailbox as well as locally. */
  const selectMessage = useCallback(
    (message: InboxMessage) => {
      setSelectedMessageId(message.id);
      if (!message.read) void markRead(message.id, true);
    },
    [markRead],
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

  const archiveSelected = useCallback(() => {
    if (selectedMessage) void moveMessage(selectedMessage.id, 'archive');
  }, [moveMessage, selectedMessage]);

  useInboxHotkeys({
    onCompose: openCompose,
    onRefresh: () => void syncAllAccounts(),
    messages: visibleMessages,
    selectedMessageId,
    onSelectMessage: selectMessage,
    onFolder: setFolder,
    onArchiveSelected: archiveSelected,
    onFocusSearch: () => searchInputRef.current,
    onEscape: () => {
      if (showComposeModal) closeCompose();
      else if (accountModal.open) closeAccountModal();
      else setSelectedMessageId(null);
    },
  });

  return (
    <div className="mx-auto flex h-full max-w-[1600px] flex-col px-4 pb-6 pt-4 sm:px-7">
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <h1 className="text-[18px] font-bold tracking-[-0.015em]">Inbox</h1>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3 py-[7px] sm:max-w-[520px]">
          <Search size={14} className="shrink-0 text-[var(--text-3)]" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder='Search or ask: "invoices from last week"'
            aria-label="Search messages"
            className="w-full bg-transparent text-[13.5px] text-[var(--text-0)] outline-none placeholder:text-[var(--text-3)]"
          />
          <kbd className="hidden shrink-0 rounded border border-[var(--border-c)] px-1 font-mono text-[11px] text-[var(--text-3)] sm:inline">
            /
          </kbd>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full bg-[var(--accent)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--accent)] md:inline-flex">
            <span className="h-[7px] w-[7px] rounded-full bg-green-500" />
            on-device · local
          </span>
          <button
            onClick={() => {
              void syncAllAccounts();
              pushToast('Synced just now');
            }}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            title="Sync all accounts (r)"
          >
            <RefreshCw size={14} className={syncing ? 'spin' : ''} />
            <span className="hidden sm:inline">Sync</span>
          </button>
          <button
            onClick={openCompose}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            title="Compose (c)"
          >
            <PenLine size={14} />
            Compose
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-3.5 lg:grid-cols-[220px_360px_minmax(0,1fr)]">
        <div className={`min-h-0 overflow-y-auto ${selectedMessage ? 'hidden lg:block' : 'block'}`}>
          <AccountRail
            onEditAccount={(account) => setAccountModal({ open: true, account })}
            onDeleteAccount={(account) => void handleDeleteAccount(account)}
          />
          <div className="mt-3.5">
            <ScheduledEmails onFeedback={pushToast} />
          </div>
        </div>

        <div className={`min-h-0 ${selectedMessage ? 'hidden lg:flex' : 'flex'} flex-col`}>
          <MessageList selectedMessageId={selectedMessageId} onSelect={selectMessage} />
        </div>

        <div className={`min-h-0 ${selectedMessage ? 'flex' : 'hidden lg:flex'} flex-col`}>
          <MessageDetail
            message={selectedMessage}
            onReply={openReply}
            onFeedback={pushToast}
            onSentReply={() => archiveSelected()}
            onBack={() => setSelectedMessageId(null)}
          />
        </div>
      </div>

      {/* Remounting on reactivation gives the modal the account it was opened
          for, which is how the same form both adds and repairs accounts. */}
      <EmailAccountModal
        key={`${accountModal.account?.id ?? 'new'}-${accountModal.open ? 'open' : 'closed'}`}
        isOpen={accountModal.open}
        {...defined('initialConfig', accountModal.account ?? undefined)}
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
