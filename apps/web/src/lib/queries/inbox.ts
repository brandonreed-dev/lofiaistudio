import { useQuery } from '@tanstack/react-query';
import type { EmailAccountConfig, InboxSummary } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Inbox counts for the Dashboard's "Today across your studio" card and the
 * sidebar's Inbox badge.
 *
 * The Inbox panel keeps its own copy in `inboxStore` while it is mounted; this
 * query is for everything that only needs the unread/starred totals. The store
 * writes its summary back here (`setQueryData`) after a sync or a read-state
 * change, and the query polls so new mail moves the badge without a navigation.
 * React Query dedupes it, so opening both panels does not double-fetch.
 */
export const inboxKeys = {
  summary: ['inbox-summary'] as const,
  /**
   * The connected email accounts (`GET /api/inbox/accounts`).
   *
   * Read by the Integrations panel's "Inbox & Email" rows and by the Calendar
   * panel's rail. `inboxStore` keeps its own copy for the Inbox panel, so the
   * two writes that change the list (`saveEmailAccount`, `deleteEmailAccount`)
   * invalidate this key — otherwise a mailbox added in Inbox would not appear in
   * Integrations until a reload.
   */
  accounts: ['inbox-accounts'] as const,
};

export function useInboxSummary() {
  return useQuery({
    queryKey: inboxKeys.summary,
    queryFn: () => api<InboxSummary>('/api/inbox/summary'),
    // Poll only while the summary itself reports at least one mailbox. The old fixed 30 s
    // interval kept asking on an install with no accounts (or every account paused), where the
    // answer could not change. Reading the count from the payload avoids a second request just
    // to decide whether to poll.
    refetchInterval: (query) => {
      const summary = query.state.data as InboxSummary | undefined;
      return summary && summary.accounts.length > 0 ? 60_000 : false;
    },
    refetchIntervalInBackground: false,
  });
}

/**
 * Every connected email account.
 *
 * The row carries connection detail (IMAP/SMTP hosts, sync interval) as well as
 * credentials. The Integrations panel renders only the non-secret fields — see
 * `integrationHelpers.ts` — and never echoes a password back to the server.
 */
export function useEmailAccounts() {
  return useQuery({
    queryKey: inboxKeys.accounts,
    queryFn: () => api<EmailAccountConfig[]>('/api/inbox/accounts'),
  });
}
