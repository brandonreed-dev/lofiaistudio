import { Mail, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { accountStatusMeta, unreadCount, unreadForAccount } from '../inboxHelpers';

interface AccountRailProps {
  /** Add an account (null) or edit/repair the one passed in. */
  onEditAccount: (account: EmailAccountConfig | null) => void;
  /** Delete an account; the panel asks for confirmation before calling this. */
  onDeleteAccount: (account: EmailAccountConfig) => void;
}

/**
 * The accounts column: pick a mailbox, see whether it is healthy, and act on it.
 *
 * Everything account-shaped lives here — including repairing an account whose
 * sign-in was refused, which is the same modal opened in edit mode.
 */
export function AccountRail({ onEditAccount, onDeleteAccount }: AccountRailProps) {
  const emailAccounts = useInboxStore((state) => state.emailAccounts);
  const selectedAccountId = useInboxStore((state) => state.selectedAccountId);
  const summary = useInboxStore((state) => state.summary);
  const syncStatus = useInboxStore((state) => state.syncStatus);
  const watchStatus = useInboxStore((state) => state.watchStatus);
  const messages = useInboxStore((state) => state.messages);
  const setSelectedAccount = useInboxStore((state) => state.setSelectedAccount);
  const syncAccount = useInboxStore((state) => state.syncAccount);

  const loadedMessages = selectedAccountId ? (messages[selectedAccountId] ?? []) : (messages['all'] ?? []);
  // The server summary is authoritative; the loaded page is the fallback while
  // it is still in flight.
  const allUnread = summary ? summary.totalUnread : unreadCount(loadedMessages);

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.5px] text-[var(--text-3)]">
          Email Accounts
        </div>
        <button
          onClick={() => onEditAccount(null)}
          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          title="Add account"
        >
          <Plus size={12} />
        </button>
      </div>
      <div className="flex flex-col">
        <button
          onClick={() => setSelectedAccount(null)}
          className={`flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0 w-full${selectedAccountId === null ? ' bg-[var(--bg-2)]' : ''}`}
        >
          <Mail size={14} />
          <div className="min-w-0 flex-1">All</div>
          {allUnread > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
              {allUnread}
            </span>
          )}
        </button>
        {emailAccounts.map((account) => {
          const status = syncStatus[account.id];
          const statusMeta = accountStatusMeta(account, status);
          const unread = unreadForAccount(summary, account.id);
          const watch = watchStatus[account.id];
          return (
            <div
              key={account.id}
              data-tone={statusMeta.tone}
              className={`flex items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0 w-full${selectedAccountId === account.id ? ' bg-[var(--bg-2)]' : ''}`}
            >
              {/* The row carries sync/edit/remove, so the primary action wraps the status + text. */}
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                onClick={() => setSelectedAccount(account.id)}
                title={statusMeta.title}
              >
                <span className="h-2 w-2 rounded-full shrink-0" style={{ background: statusMeta.dotColor }} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                    {account.label || account.email}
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
                  {statusMeta.detail && <div className="text-[10px] text-[var(--text-3)]">{statusMeta.detail}</div>}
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
        {emailAccounts.length === 0 && (
          <div className="p-3 text-center text-xs text-[var(--text-3)]">
            No email accounts connected.
            <br />
            <button onClick={() => onEditAccount(null)} className="text-[var(--accent)] underline mt-1">
              Connect one to get started
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
