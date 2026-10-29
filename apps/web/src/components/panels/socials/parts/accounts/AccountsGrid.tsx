import type { SocialAccount } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui';
import { btnSecondary } from '../shared/buttons';
import { AccountCard } from './AccountCard';
import type { AccountRow } from '../../types';

/**
 * The account grid, with three distinct empty states.
 *
 * They are separate messages on purpose: "no accounts yet" is a first-run greeting, "your
 * filter matched nothing" is a search that can be cleared, and "the read failed" is a fault
 * with a retry. Collapsing them is how a failed fetch ends up looking like an empty account
 * list — the bug `TriggersView` had for five separate catches.
 *
 * (`isLoading` renders nothing rather than a skeleton: the panel's read is local and fast,
 * and a flash of "No accounts yet" before the answer is a worse lie than a moment of space.)
 */
export function AccountsGrid({
  rows,
  total,
  busy,
  error,
  onRetry,
  onClearFilters,
  onOpen,
  onToggle,
  onConnect,
}: {
  rows: AccountRow[];
  /** The unfiltered count — what distinguishes "none" from "none matched". */
  total: number;
  busy: boolean;
  error?: string;
  onRetry: () => void;
  onClearFilters: () => void;
  onOpen: (accountId: string) => void;
  onToggle: (account: SocialAccount, enabled: boolean) => void;
  onConnect: () => void;
}) {
  if (error) {
    return (
      <EmptyState
        title="Could not read your social accounts"
        subtitle={error}
        action={
          <button type="button" className={btnSecondary} onClick={onRetry}>
            Retry
          </button>
        }
      />
    );
  }

  if (total === 0) {
    return (
      <EmptyState
        title="No social accounts connected yet"
        subtitle="Bluesky is the platform this build can connect to and publish on. Everything else is listed with the reason it cannot."
        action={
          <button type="button" className={btnSecondary} onClick={onConnect}>
            Connect an account
          </button>
        }
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No account matches this filter"
        subtitle="Clear the search or pick another platform."
        action={
          <button type="button" className={btnSecondary} onClick={onClearFilters}>
            Clear filters
          </button>
        }
      />
    );
  }

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
      {rows.map((row) => (
        <AccountCard key={row.account.id} row={row} busy={busy} onOpen={onOpen} onToggle={onToggle} />
      ))}
    </div>
  );
}
