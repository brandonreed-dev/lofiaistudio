import { useQuery } from '@tanstack/react-query';
import type { InboxSummary } from '@lofiaistudio/shared';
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
};

export function useInboxSummary() {
  return useQuery({
    queryKey: inboxKeys.summary,
    queryFn: () => api<InboxSummary>('/api/inbox/summary'),
    // The shell's badge is always mounted, so this is what notices new mail
    // (the server syncs on its own schedule even when the Inbox is closed).
    refetchInterval: 30_000,
  });
}
