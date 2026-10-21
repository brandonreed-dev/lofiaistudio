import { useQuery } from '@tanstack/react-query';
import type { InboxSummary } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Inbox counts for the Dashboard's "Today across your studio" card.
 *
 * The Inbox panel keeps its own copy in `inboxStore` while it is mounted; this
 * query is for panels that only need the unread/starred totals. React Query
 * dedupes it, so opening both panels does not double-fetch.
 */
export const inboxKeys = {
  summary: ['inbox-summary'] as const,
};

export function useInboxSummary() {
  return useQuery({
    queryKey: inboxKeys.summary,
    queryFn: () => api<InboxSummary>('/api/inbox/summary'),
  });
}
