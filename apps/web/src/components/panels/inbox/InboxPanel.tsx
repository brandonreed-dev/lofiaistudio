import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PenLine, RefreshCw, Search } from 'lucide-react';
import type { ComposeEmailRequest, EmailAccountConfig, InboxMessage } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useAppDialog } from '@/components/ui/dialog';
import { createEntity, useCollection } from '@/lib/queries/collections';
import { useInboxStore } from '@/stores/inboxStore';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { ComposeEmailModal } from './ComposeEmailModal';
import { EmailAccountModal } from './EmailAccountModal';
import { ModelParamsChip } from '../shared/params/ModelParamsChip';
import { ModelParamsDrawer } from '../shared/params/ModelParamsDrawer';
import { TextModelParams } from '../shared/params/TextModelParams';
import { useInboxHotkeys } from './hooks/useInboxHotkeys';
import { useScopedAccounts } from './hooks/useScopedAccounts';
import { ProjectScopeSelect } from '../shared/ProjectScopeSelect';
import { AccountRail } from './parts/AccountRail';
import { MessageDetail } from './parts/MessageDetail';
import { MessageList } from './parts/MessageList';
import { ScheduledEmails } from './parts/ScheduledEmails';
import { filterByListTab, filterBySmartView, filterMessages } from './inboxHelpers';
import { nextTaskKey, tasksByColumn } from '../tasks/taskBoardHelpers';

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
  const isLoading = useInboxStore((state) => state.isLoading);
  const pendingOpenMessageId = useInboxStore((state) => state.pendingOpenMessageId);
  const consumeOpenMessage = useInboxStore((state) => state.consumeOpenMessage);
  const loadMessage = useInboxStore((state) => state.loadMessage);
  const loadMessages = useInboxStore((state) => state.loadMessages);
  const setListTab = useInboxStore((state) => state.setListTab);
  const setSelectedAccount = useInboxStore((state) => state.setSelectedAccount);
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
  // The mailboxes the scope allows: the rail, the list, the detail pane and the hotkeys' reachable set
  // all narrow to these, so no two surfaces can disagree about what this project holds.
  const { accounts: scopedAccounts, ids: accountIds } = useScopedAccounts();
  // The board's cards, so a task created from a message lands where the board puts one.
  const { data: boardTasks = [] } = useCollection('tasks');

  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [showParams, setShowParams] = useState(false);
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

  /**
   * A deep link (the Calendar's "Open in Inbox") asks for one message to be
   * opened. It may not be in the loaded list — the panel only loads the folder
   * it is showing — so the message is looked up by id first, then the filters
   * that could hide it are cleared and it is selected. The request is spent
   * either way, so it fires once instead of on every later visit.
   */
  useEffect(() => {
    if (!pendingOpenMessageId || isLoading) return;
    let cancelled = false;

    const open = async () => {
      const known = Object.values(messages)
        .flat()
        .find((message) => message.id === pendingOpenMessageId);
      const target = known ?? (await loadMessage(pendingOpenMessageId));
      if (cancelled) return;
      if (target) {
        // `all` is the unfiltered bucket, so drop the account filter to keep the
        // message in scope; `setFolder` also clears the smart view.
        setSelectedAccount(null);
        setFolder(target.folder);
        setListTab('all');
        setSearchQuery('');
        setSelectedMessageId(target.id);
        // Load the folder the message lives in, so it is in the list it renders from.
        void loadMessages(undefined, target.folder);
      }
      consumeOpenMessage();
    };

    void open();
    return () => {
      cancelled = true;
    };
  }, [
    consumeOpenMessage,
    isLoading,
    loadMessage,
    loadMessages,
    messages,
    pendingOpenMessageId,
    setFolder,
    setListTab,
    setSearchQuery,
    setSelectedAccount,
  ]);

  const visibleMessages = useMemo(() => {
    const loaded = selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? []);
    // Narrowed to the mailboxes the scope allows, before any view/search filtering — the same rule the
    // rail and the list apply, so the detail pane can never show a message the list would not.
    const inScope = loaded.filter((message) => accountIds.has(message.accountId));
    const scoped = filterBySmartView(inScope, smartView, aiTags);
    return filterByListTab(filterMessages(scoped, searchQuery), listTab, aiTags);
  }, [accountIds, aiTags, listTab, messages, searchQuery, selectedAccountId, smartView]);

  /**
   * A mailbox the scope excludes must not stay selected.
   *
   * Its messages are filtered out, so leaving it selected would show an empty list under a rail row that
   * is no longer listed — the contradiction the Storage panel's source strip avoids the same way.
   */
  useEffect(() => {
    if (selectedAccountId && !scopedAccounts.some((account) => account.id === selectedAccountId)) {
      setSelectedAccount(null);
    }
  }, [scopedAccounts, selectedAccountId, setSelectedAccount]);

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

  const handleSaveAccount = async (
    config: EmailAccountConfig,
    oauthSessionId?: string,
    calendarOAuthSessionId?: string,
  ) => {
    await saveEmailAccount(config, oauthSessionId, calendarOAuthSessionId);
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

  /**
   * Turn a message into a board card.
   *
   * The Tasks panel owns the `tasks` collection, but the create path is the shared one
   * every panel uses (`createEntity`), so this needs no new endpoint — only the board's
   * two pure helpers, to put the card at the end of Todo with the next display key.
   * Before this the button was a toast that claimed a task had been created.
   */
  const createTaskFromMessage = useCallback(
    (message: InboxMessage) => {
      const subject = message.subject || 'Email follow-up';
      const todoColumn = tasksByColumn(boardTasks).todo;
      const order = todoColumn.length ? todoColumn[todoColumn.length - 1]!.order + 1 : 0;
      void createEntity('tasks', {
        name: subject,
        key: nextTaskKey(boardTasks),
        description: `From ${message.from} — ${subject}`,
        status: 'todo',
        priority: 'medium',
        labels: [],
        subtasks: [],
        comments: [],
        order,
      }).then(() => pushToast(`Task created in Tasks: ${subject}`));
    },
    [boardTasks, pushToast],
  );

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
      if (showParams) setShowParams(false);
      else if (showComposeModal) closeCompose();
      else if (accountModal.open) closeAccountModal();
      else setSelectedMessageId(null);
    },
  });

  return (
    <div className="mx-auto flex h-full flex-col px-7 pb-12 pt-6">
      <div className="mb-3 flex flex-wrap items-center gap-2.5">
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">Inbox</h1>
        <ProjectScopeSelect id="inbox-scope" />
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
          <ModelParamsChip className="hidden md:inline-flex" onOpen={() => setShowParams(true)} />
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

      <div className="relative grid min-h-0 flex-1 gap-3.5 lg:grid-cols-[220px_360px_minmax(0,1fr)]">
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
            onCreateTask={createTaskFromMessage}
            onSentReply={() => archiveSelected()}
            onBack={() => setSelectedMessageId(null)}
          />
        </div>

        {showParams && (
          <ModelParamsDrawer label="Model & parameters" onClose={() => setShowParams(false)}>
            <p className="mb-3 text-[12px] text-[var(--text-2)]">
              Used for on-device summaries, classification, smart replies and translation.
            </p>
            <TextModelParams />
          </ModelParamsDrawer>
        )}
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
