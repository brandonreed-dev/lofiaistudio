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
import { useProjectScope } from '../../shared/useProjectScope';
import type { SocialDirectory } from '../types';

/**
 * The reads the panel needs, merged once — **and narrowed to the project scope**.
 *
 * The account is the unit of attribution: a post names its targets, an inbound item names its account,
 * and neither carries a project of its own. So the scope is applied here, where the three lists are
 * built, rather than in each tab:
 *
 * - the **grid** shows the accounts in scope;
 * - a **post** stays when *any* of its targets is in scope (a post to two projects' accounts is a real
 *   thing, and hiding it from one of them would make its status unreadable in the project that queued
 *   it);
 * - an **item** stays when its account is in scope.
 *
 * `postRows`/`inboundRows` still receive the **full** account list for their labels, because a target
 * outside the scope has not been removed — calling it “Removed account” would be a different, false
 * story.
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
  const { isVisible } = useProjectScope();

  const accounts = accountsQuery.data;
  const posts = postsQuery.data;
  const inbound = inboxQuery.data;

  const scopedAccounts = useMemo(() => (accounts ?? []).filter((account) => isVisible(account)), [accounts, isVisible]);
  const accountIds = useMemo(() => new Set(scopedAccounts.map((account) => account.id)), [scopedAccounts]);
  const scopedPosts = useMemo(
    () => (posts ?? []).filter((post) => post.targetAccountIds.some((id) => accountIds.has(id))),
    [posts, accountIds],
  );
  const scopedInbound = useMemo(
    () => (inbound ?? []).filter((item) => accountIds.has(item.accountId)),
    [inbound, accountIds],
  );

  // `data ?? []` would be a fresh array every render, so the memo would recompute every render too —
  // keyed on the query's own value instead.
  const rows = useMemo(() => accountRows(scopedAccounts), [scopedAccounts]);
  const queue = useMemo(() => sortPostRows(postRows(scopedPosts, accounts ?? [])), [scopedPosts, accounts]);
  const feed = useMemo(() => inboundRows(scopedInbound, accounts ?? []), [scopedInbound, accounts]);

  return {
    accounts: scopedAccounts,
    rows,
    posts: scopedPosts,
    postRows: queue,
    inbound: scopedInbound,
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
