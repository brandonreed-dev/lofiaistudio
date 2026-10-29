import { EmptyState } from '@/components/ui';
import { btnSecondary } from '../shared/buttons';
import { InboundCard, SocialsFeedNote } from './InboundCard';
import type { InboundRow } from '../../types';

/**
 * The inbound feed, with the same four states the queue distinguishes.
 *
 * "Nothing has synced yet" is not the same as "nothing arrived": the first is a first-run greeting with
 * a Sync button, the second is an honest all-clear, and the third — the read failing — must not look
 * like either. Collapsing them is how a failed fetch ends up presented as a quiet day.
 */
export function FeedTab({
  rows,
  total,
  accounts,
  search,
  busy,
  error,
  outcome,
  onSync,
  onRetry,
  onClearSearch,
  onReply,
  onToggleRead,
  onConnect,
}: {
  rows: InboundRow[];
  /** Every item, before the search — so "nothing arrived" and "nothing matched" stay distinct. */
  total: number;
  /** How many accounts could deliver a feed at all. */
  accounts: number;
  search: string;
  busy: boolean;
  error?: string;
  outcome?: string;
  onSync: () => void;
  onRetry: () => void;
  onClearSearch: () => void;
  onReply: (row: InboundRow) => void;
  onToggleRead: (row: InboundRow) => void;
  onConnect: () => void;
}) {
  if (error && total === 0) {
    return (
      <EmptyState
        title="Could not read the feed"
        subtitle={error}
        action={
          <button type="button" className={btnSecondary} onClick={onRetry}>
            Retry
          </button>
        }
      />
    );
  }

  if (accounts === 0) {
    return (
      <EmptyState
        title="No account to read"
        subtitle="The feed shows replies, mentions and messages for accounts connected here. Connect one, then sync."
        action={
          <button type="button" className={btnSecondary} onClick={onConnect}>
            Connect an account
          </button>
        }
      />
    );
  }

  if (total === 0) {
    return (
      <EmptyState
        title="Nothing has arrived yet"
        subtitle="Replies, mentions and messages are pulled on a fifteen-minute timer. Sync now to read them immediately."
        action={
          <button type="button" className={btnSecondary} onClick={onSync} disabled={busy}>
            {busy ? 'Syncing…' : 'Sync now'}
          </button>
        }
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="Nothing matches this search"
        {...(search ? { subtitle: `Nothing matched “${search}”.` } : {})}
        action={
          <button type="button" className={btnSecondary} onClick={onClearSearch}>
            Clear search
          </button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* A partial failure still brought items in, so the sentence sits above the list rather than
          replacing it — the same rule the queue's `partial` status follows. */}
      {(error || outcome) && (
        <p
          role={error ? 'alert' : 'status'}
          className={`text-[11.5px] ${error ? 'text-[var(--red)]' : 'text-[var(--text-3)]'}`}
        >
          {error ?? outcome}
        </p>
      )}

      {rows.map((row) => (
        <InboundCard key={row.item.id} row={row} busy={busy} onReply={onReply} onToggleRead={onToggleRead} />
      ))}

      <SocialsFeedNote />
    </div>
  );
}
