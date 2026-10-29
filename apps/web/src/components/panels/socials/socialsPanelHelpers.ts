import type { SocialAccount, SocialAnalyticsWindow, SocialPost, SocialPlatform } from '@lofiaistudio/shared';
import { SOCIAL_ANALYTICS_WINDOWS, socialPostLimit } from '@lofiaistudio/shared';
import { platformLabel, POST_STATUS_META, STATUS_META } from './socialsCatalog';
import type { PostRow, SocialsTab } from './types';

/**
 * The panel's tab contract and the queue's derivations.
 *
 * The tab is **URL state**, like the Users console's, because `/posts` deep-links into the queue —
 * that is what makes the redirect a real destination rather than a bounce.
 */

const TABS: readonly SocialsTab[] = ['accounts', 'queue', 'feed', 'analytics'];

/**
 * The Analytics window.
 *
 * **Not persisted**, and not URL state either: it is a lens on one tab, not a destination. A shared
 * link into "90 days" would be a link into a view, which is what `?tab=analytics` already is.
 */
export function analyticsWindowOptions(): { value: SocialAnalyticsWindow; label: string }[] {
  return SOCIAL_ANALYTICS_WINDOWS.map((days) => ({ value: days, label: `${days}d` }));
}

/** A stored or linked tab, falling back to Accounts for anything the union does not know. */
export function parseSocialsTab(value: string | null): SocialsTab {
  return TABS.includes(value as SocialsTab) ? (value as SocialsTab) : 'accounts';
}

/** The search string for a tab; empty for the default, so the base URL stays `/socials`. */
export function socialsTabSearch(tab: SocialsTab): string {
  return tab === 'accounts' ? '' : `?tab=${tab}`;
}

/**
 * Project stored posts into the queue's shape.
 *
 * A target whose account has since been removed still contributes a label — its own id — because a
 * post that fanned out to three networks must not look like it targeted two.
 */
export function postRows(posts: SocialPost[], accounts: SocialAccount[]): PostRow[] {
  return posts.map((post) => {
    const meta = POST_STATUS_META[post.status] ?? POST_STATUS_META.draft;
    const labels = post.targetAccountIds.map((id) => {
      const account = accounts.find((candidate) => candidate.id === id);
      return account ? `${platformLabel(account.platform)} · ${account.name}` : `Removed account (${id})`;
    });

    const failures = post.results.filter((result) => result.status === 'failed');
    const detail = failures.length
      ? failures.map((failure) => failure.error ?? 'The platform refused the post.').join(' · ')
      : meta.caption;

    return {
      post,
      statusLabel: meta.label,
      statusTone: meta.tone,
      targetLabels: labels,
      timing: post.publishedAt ?? post.scheduledAt ?? '',
      detail,
    } satisfies PostRow;
  });
}

/** The queue's own order: what is due soonest first, then drafts, then what already went out. */
export function sortPostRows(rows: PostRow[]): PostRow[] {
  const rank: Record<string, number> = { scheduled: 0, publishing: 1, draft: 2, partial: 3, failed: 3, published: 4 };
  return [...rows].sort((left, right) => {
    const byState = (rank[left.post.status] ?? 5) - (rank[right.post.status] ?? 5);
    if (byState !== 0) return byState;
    // Within a state, the soonest / most recent time first; a draft has none and sorts last.
    return (right.timing || '').localeCompare(left.timing || '');
  });
}

/** The accounts a post may target: the enabled ones, since a paused account cannot publish. */
export function targetableAccounts(accounts: SocialAccount[]): SocialAccount[] {
  return accounts.filter((account) => account.enabled && account.status !== 'needs_reauth');
}

/**
 * The platforms a body is too long for.
 *
 * Per platform, because the limits differ by an order of magnitude: 300 characters reaches Bluesky
 * and falls far short of a Reddit title. A composer that warned once, at the largest limit, would
 * let a post be refused at publish time on the network with the smallest one.
 */
export function lengthProblems(
  body: string,
  accounts: SocialAccount[],
): { accountId: string; label: string; limit: number; length: number }[] {
  const length = body.length;
  return accounts.flatMap((account) => {
    const limit = socialPostLimit(account.platform as SocialPlatform);
    if (typeof limit !== 'number' || length <= limit) return [];
    return [{ accountId: account.id, label: platformLabel(account.platform), limit, length }];
  });
}

/** A `queued / next run` caption, or `—` when the queue is empty. */
export function queueCaption(summary: { scheduledPosts: number; nextScheduledAt?: string } | undefined): string {
  if (!summary) return 'Reading the queue…';
  if (summary.scheduledPosts === 0) return 'Nothing queued';
  if (!summary.nextScheduledAt) return `${summary.scheduledPosts} queued`;
  return `${summary.scheduledPosts} queued · next ${new Date(summary.nextScheduledAt).toLocaleString()}`;
}

/** The first reason a post cannot be published, or `undefined`. */
export function publishRefusal(post: PostRow): string | undefined {
  if (post.post.status === 'published') return 'This post has already been published.';
  if (post.post.status === 'publishing') return 'This post is being published right now.';
  if (post.post.targetAccountIds.length === 0) return 'This post has no target account.';
  return undefined;
}

/** The queue filtered by the panel's one search box. */
export function filterPostRows(rows: PostRow[], search: string): PostRow[] {
  const term = search.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter((row) =>
    [row.post.name, row.post.body, ...row.targetLabels].some((value) => value.toLowerCase().includes(term)),
  );
}

/** The status meta for an account, used by the composer's target list. */
export function accountStatusCaption(account: SocialAccount): string {
  const meta = STATUS_META[account.status] ?? STATUS_META.unchecked;
  return account.lastError ?? meta.caption;
}
