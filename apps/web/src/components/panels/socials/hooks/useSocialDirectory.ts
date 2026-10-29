import { useMemo } from 'react';
import {
  useSocialAccounts,
  useSocialInbox,
  useSocialPlatforms,
  useSocialPosts,
  useSocialSummary,
} from '@/lib/queries/social';
import { accountRows } from '../socialsHelpers';
import { postRows, sortPostRows } from '../socialsPanelHelpers';
import { inboundRows } from '../socialFeedHelpers';
import type { SocialDirectory } from '../types';

/**
 * The reads the panel needs, merged once.
 *
 * The `useIntegrationSources` / `useServerSources` shape: one place asks for what the panel draws, so
 * a part never fetches and the derived rows are computed once rather than per component. React Query
 * dedupes against the sidebar's own `summary` read, so opening the panel costs one request more than
 * the badge does.
 */
export function useSocialDirectory(): SocialDirectory {
  const accountsQuery = useSocialAccounts();
  const summaryQuery = useSocialSummary();
  const platformsQuery = useSocialPlatforms();
  const postsQuery = useSocialPosts();
  const inboxQuery = useSocialInbox();

  const accounts = accountsQuery.data;
  const posts = postsQuery.data;
  const inbound = inboxQuery.data;

  // `data ?? []` would be a fresh array every render, so the memo would recompute every render too —
  // keyed on the query's own value instead.
  const rows = useMemo(() => accountRows(accounts ?? []), [accounts]);
  const queue = useMemo(() => (posts ? sortPostRows(postRows(posts, accounts ?? [])) : []), [posts, accounts]);
  const feed = useMemo(() => inboundRows(inbound ?? [], accounts ?? []), [inbound, accounts]);

  return {
    accounts: accounts ?? [],
    rows,
    posts: posts ?? [],
    postRows: queue,
    inbound: inbound ?? [],
    inboundRows: feed,
    summary: summaryQuery.data,
    platforms: platformsQuery.data ?? [],
    // Only the three lists gate the panel: the catalogue and the summary are decoration, and a failure
    // to read them must not hide the accounts, posts and items that did load.
    isLoading: accountsQuery.isLoading || postsQuery.isLoading || inboxQuery.isLoading,
    error:
      accountsQuery.error instanceof Error
        ? accountsQuery.error.message
        : postsQuery.error instanceof Error
          ? postsQuery.error.message
          : inboxQuery.error instanceof Error
            ? inboxQuery.error.message
            : undefined,
  };
}
