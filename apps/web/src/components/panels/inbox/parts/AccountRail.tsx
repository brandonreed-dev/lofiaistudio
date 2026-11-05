import { Mail, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { useScopedAccounts } from '../hooks/useScopedAccounts';
import {
  FOLDER_META,
  FOLDER_ORDER,
  SMART_VIEW_META,
  SMART_VIEW_ORDER,
  accountStatusMeta,
  filterBySmartView,
  unreadCount,
  unreadForAccount,
} from '../inboxHelpers';

interface AccountRailProps {
  /** Add an account (null) or edit/repair the one passed in. */
  onEditAccount: (account: EmailAccountConfig | null) => void;
  /** Delete an account; the panel asks for confirmation before calling this. */
  onDeleteAccount: (account: EmailAccountConfig) => void;
}

/**
 * The left sidebar of the redesigned inbox: folders, AI smart views, then the
 * accounts column (mailbox picker + health + actions).
 *
 * Everything account-shaped lives here — including repairing an account whose
 * sign-in was refused, which is the same modal opened in edit mode.
 */
export function AccountRail({ onEditAccount, onDeleteAccount }: AccountRailProps) {
  const selectedAccountId = useInboxStore((state) => state.selectedAccountId);
  const summary = useInboxStore((state) => state.summary);
  const syncStatus = useInboxStore((state) => state.syncStatus);
  const watchStatus = useInboxStore((state) => state.watchStatus);
  const messages = useInboxStore((state) => state.messages);
  const folder = useInboxStore((state) => state.folder);
  const smartView = useInboxStore((state) => state.smartView);
  const aiTags = useInboxStore((state) => state.aiTags);
  const setSelectedAccount = useInboxStore((state) => state.setSelectedAccount);
  const setFolder = useInboxStore((state) => state.setFolder);
  const setSmartView = useInboxStore((state) => state.setSmartView);
  const syncAccount = useInboxStore((state) => state.syncAccount);
  const { accounts, ids: accountsInScope, hiddenByScope, label } = useScopedAccounts();

  const loadedMessages = (selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? [])).filter(
    (message) => accountsInScope.has(message.accountId),
  );
  // The server summary is authoritative; the loaded page is the fallback while it is still in flight.
  // Under a scope only the visible accounts' unread counts, because `totalUnread` is Studio-wide and
  // would contradict the column right below it.
  const allUnread = summary
    ? accounts.reduce((total, account) => total + unreadForAccount(summary, account.id), 0)
    : unreadCount(loadedMessages);
  const inboxUnread = unreadForAccount(summary, selectedAccountId);
  const needsReplyCount = filterBySmartView(loadedMessages, 'needs-reply', aiTags).length;

  const navClass = (active: boolean) =>
    `flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] text-left transition-colors hover:bg-[var(--bg-3)] ${
      active ? 'bg-[var(--bg-3)] font-semibold text-[var(--accent)]' : 'text-[var(--text-1)]'
    }`;

  return (
    <div className="flex flex-col gap-4" data-testid="inbox-sidebar">
      <nav aria-label="Folders">
        {FOLDER_ORDER.map((key) => {
          const FolderIcon = FOLDER_META[key].icon;
          const active = folder === key && smartView === null;
          // Starred is a flag query, so its badge would be a different fetch;
          // the inbox count is the one the summary already carries.
          const count = key === 'inbox' ? inboxUnread : 0;
          return (
            <button
              key={key}
              onClick={() => {
                setFolder(key);
                setSmartView(null);
              }}
              aria-pressed={active}
              className={navClass(active)}
            >
              <FolderIcon size={15} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{FOLDER_META[key].label}</span>
              {count > 0 && (
                <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div>
        <div className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">
          Smart views · AI
        </div>
        <nav aria-label="Smart views">
          {SMART_VIEW_ORDER.map((view) => {
            const ViewIcon = SMART_VIEW_META[view].icon;
            const active = smartView === view;
            const count =
              view === 'needs-reply' ? needsReplyCount : filterBySmartView(loadedMessages, view, aiTags).length;
            return (
              <button
                key={view}
                onClick={() => {
                  setFolder('inbox');
                  setSmartView(active ? null : view);
                }}
                aria-pressed={active}
                className={navClass(active)}
              >
                <ViewIcon size={15} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{SMART_VIEW_META[view].label}</span>
                {count > 0 && (
                  <span className="rounded-lg bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between px-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-3)]">Accounts</div>
          <button
            onClick={() => onEditAccount(null)}
            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            title="Add account"
          >
            <Plus size={12} />
          </button>
        </div>
        <div className="flex flex-col">
          <button onClick={() => setSelectedAccount(null)} className={navClass(selectedAccountId === null)}>
            <Mail size={14} />
            <div className="min-w-0 flex-1 truncate">All accounts</div>
            {allUnread > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                {allUnread}
              </span>
            )}
          </button>
          {accounts.map((account) => {
            const status = syncStatus[account.id];
            const statusMeta = accountStatusMeta(account, status);
            const unread = unreadForAccount(summary, account.id);
            const watch = watchStatus[account.id];
            const active = selectedAccountId === account.id;
            return (
              <div
                key={account.id}
                data-tone={statusMeta.tone}
                className={`flex items-center gap-1 rounded-lg px-1 py-0.5 transition-colors hover:bg-[var(--bg-3)] ${active ? 'bg-[var(--bg-3)]' : ''}`}
              >
                {/* The row carries sync/edit/remove, so the primary action wraps the status + text. */}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-[7px] text-left"
                  onClick={() => setSelectedAccount(account.id)}
                  title={statusMeta.title}
                >
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ background: statusMeta.dotColor }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium">
                      <span className="min-w-0 flex-1 truncate">{account.label || account.email}</span>
                      {unread > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                          {unread}
                        </span>
                      )}
                      {watch?.phase === 'watching' && (
                        <span
                          className="inline-flex h-3.5 items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-[5px] text-[9px] font-semibold text-[var(--green)]"
                          data-testid="watch-live"
                          title={`Live: watching ${watch.mailbox ?? 'INBOX'}${watch.lastMailAt ? ` — last mail ${new Date(watch.lastMailAt).toLocaleTimeString()}` : ''}`}
                        >
                          Live
                        </span>
                      )}
                      {watch?.phase === 'retrying' && (
                        <span
                          className="inline-flex h-3.5 items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-[5px] text-[9px] font-semibold text-[var(--amber)]"
                          data-testid="watch-retrying"
                          title={`Live updates reconnecting (attempt ${watch.attempts})${watch.lastError ? `: ${watch.lastError}` : ''}`}
                        >
                          Reconnecting
                        </span>
                      )}
                    </div>
                    {statusMeta.detail && (
                      <div className="truncate text-[10px] text-[var(--text-3)]">{statusMeta.detail}</div>
                    )}
                  </div>
                </button>
                <button
                  onClick={() => void syncAccount(account.id)}
                  disabled={status?.syncing}
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  title="Sync"
                >
                  <RefreshCw size={10} className={status?.syncing ? 'spin' : ''} />
                </button>
                <button
                  onClick={() => onEditAccount(account)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  title={account.status === 'needs_auth' ? 'Sign in again' : 'Edit account'}
                >
                  <Pencil size={10} />
                </button>
                <button
                  onClick={() => onDeleteAccount(account)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                  title="Remove"
                >
                  <Trash2 size={10} className="text-red-400" />
                </button>
              </div>
            );
          })}
          {accounts.length === 0 && (
            <div className="p-3 text-center text-xs text-[var(--text-3)]">
              {hiddenByScope ? (
                <>
                  No mailboxes in {label}.
                  <br />A mailbox belongs to the project it was connected in; the rest are in Internal.
                </>
              ) : (
                <>
                  No email accounts connected.
                  <br />
                  <button onClick={() => onEditAccount(null)} className="text-[var(--accent)] underline mt-1">
                    Connect one to get started
                  </button>
                </>
              )}
            </div>
          )}
          {/*
            Renamed from "Add account or social feed". This dialog adds a **mailbox**, and a social
            account is a different record with its own form in its own panel — so the label states what
            the click actually does. Socials has its own nav entry directly beneath Inbox.
          */}
          <button
            onClick={() => onEditAccount(null)}
            className="mt-1 flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[var(--text-3)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-1)]"
          >
            <Plus size={15} className="shrink-0" />
            <span className="truncate">Add email account</span>
          </button>
        </div>
      </div>
    </div>
  );
}
