import type {
  SocialAnalytics,
  SocialAnalyticsWindow,
  SocialEngagementRow,
  SocialFollowerSeries,
  SocialInboundHeatmapCell,
  SocialInboundItem,
  SocialMetricsSnapshot,
  SocialPost,
  SocialAccount,
} from '@lofiaistudio/shared';
import { SOCIAL_ANALYTICS_WINDOWS } from '@lofiaistudio/shared';

/**
 * The Analytics figures, built from what the app actually recorded.
 *
 * **Pure**, and separate from the route, because the honesty rules below are the whole feature and each
 * one is a way a chart can lie:
 *
 *  - **A gap is a gap.** The follower chart plots recorded snapshots only; nothing interpolates between
 *    them, so a week without a sync shows as a break rather than a straight line implying data.
 *  - **One point is not a trend.** `change` is absent below two points, and `netChange` sums only the
 *    accounts that have one, counted in `accountsWithHistory`. Summing a missing change as `0` would
 *    report a flat month as growth.
 *  - **Counts, never rates.** There are no impressions, so `likes + replies + reposts` is reported as a
 *    count. A "% engagement rate" would need a denominator the APIs do not give us.
 *  - **A sparse publishing series.** Only days with a published post appear; zero-filling a chart of
 *    absent rows would draw a busy month as an idle one.
 */

export interface SocialAnalyticsInput {
  accounts: SocialAccount[];
  posts: SocialPost[];
  inbound: SocialInboundItem[];
  snapshots: SocialMetricsSnapshot[];
}

export interface SocialAnalyticsOptions {
  now?: Date;
  windowDays?: number;
}

/** The sentences the panel prints under the figures. Exported so a test can pin them. */
export const SOCIAL_ANALYTICS_LIMITS = [
  'Impressions, link clicks, conversions and sentiment are not exposed by the APIs this build can reach, so no figure stands in for them.',
  'Engagement is reported as raw counts. A rate would need impressions as a denominator, which neither platform returns.',
  'Follower growth plots the snapshots a sync recorded: a day without a sync is a gap in the line, not a zero.',
  'Inbound volume is grouped in this machine’s local time, because the platform’s own timestamp is a UTC instant and a weekday is a local idea.',
] as const;

/** A stored or linked window, falling back to thirty days for anything the union does not know. */
export function parseAnalyticsWindow(value: unknown): SocialAnalyticsWindow {
  const parsed =
    typeof value === 'string' ? Number.parseInt(value, 10) : typeof value === 'number' ? value : Number.NaN;
  return (SOCIAL_ANALYTICS_WINDOWS as readonly number[]).includes(parsed) ? (parsed as SocialAnalyticsWindow) : 30;
}

/** The instant the window opens at. */
export function windowStart(now: Date, windowDays: number): number {
  return now.getTime() - windowDays * 86_400_000;
}

/** The instant an ISO string names, when it is inside the window — otherwise `undefined`. */
function within(iso: string | undefined, from: number, now: number): number | undefined {
  if (!iso) return undefined;
  const stamp = Date.parse(iso);
  if (!Number.isFinite(stamp)) return undefined;
  return stamp >= from && stamp <= now ? stamp : undefined;
}

export function buildSocialAnalytics(
  input: SocialAnalyticsInput,
  options: SocialAnalyticsOptions = {},
): SocialAnalytics {
  const now = options.now ?? new Date();
  const windowDays = parseAnalyticsWindow(options.windowDays);
  const from = windowStart(now, windowDays);

  return {
    windowDays,
    generatedAt: now.toISOString(),
    followers: followerFigures(input, from, now.getTime()),
    engagement: engagementFigures(input.posts, from, now.getTime()),
    publishing: publishingFigures(input.posts, from, now.getTime()),
    inbound: inboundFigures(input.inbound, from, now.getTime()),
    limits: [...SOCIAL_ANALYTICS_LIMITS],
  };
}

/** One series per account that recorded a snapshot in the window. */
function followerFigures(input: SocialAnalyticsInput, from: number, now: number): SocialAnalytics['followers'] {
  const series: SocialFollowerSeries[] = [];

  for (const account of input.accounts) {
    const points = input.snapshots
      .filter((snapshot) => snapshot.accountId === account.id && typeof snapshot.followers === 'number')
      .flatMap((snapshot) => {
        const stamp = within(snapshot.capturedAt, from, now);
        return stamp === undefined ? [] : [{ at: snapshot.capturedAt, followers: snapshot.followers as number, stamp }];
      })
      .sort((left, right) => left.stamp - right.stamp)
      .map(({ at, followers }) => ({ at, followers }));

    if (points.length === 0) continue;

    const first = points[0]!.followers;
    const last = points[points.length - 1]!.followers;
    series.push({
      accountId: account.id,
      platform: account.platform,
      name: account.name,
      points,
      // Two points are the minimum that can describe a direction.
      ...(points.length >= 2 ? { change: last - first } : {}),
    });
  }

  const withChange = series.filter((entry) => typeof entry.change === 'number');

  return {
    series,
    current: series.reduce((total, entry) => total + entry.points[entry.points.length - 1]!.followers, 0),
    netChange: withChange.reduce((total, entry) => total + (entry.change ?? 0), 0),
    accountsWithHistory: withChange.length,
    reportingAccounts: series.length,
  };
}

/** Per-post counts, summed across the targets that reported them, best first. */
function engagementFigures(posts: SocialPost[], from: number, now: number): SocialAnalytics['engagement'] {
  const rows: SocialEngagementRow[] = [];

  for (const post of posts) {
    // A draft has no results and a failed post has none worth counting, so both fall out here.
    if (post.status !== 'published' && post.status !== 'partial') continue;
    const reported = post.results.filter((result) => result.engagement);
    if (reported.length === 0) continue;

    // The window is applied to when it went out: the window is the period the reader chose to look at.
    const publishedAt = post.publishedAt ?? reported[0]?.at;
    if (within(publishedAt, from, now) === undefined) continue;

    const likes = reported.reduce((total, result) => total + result.engagement!.likes, 0);
    const replies = reported.reduce((total, result) => total + result.engagement!.replies, 0);
    const reposts = reported.reduce((total, result) => total + result.engagement!.reposts, 0);

    rows.push({
      postId: post.id,
      name: post.name,
      ...(publishedAt ? { publishedAt } : {}),
      likes,
      replies,
      reposts,
      total: likes + replies + reposts,
      reportingAccounts: reported.length,
    });
  }

  // Best first, and a stable tie-break so two runs cannot disagree about the order.
  rows.sort((left, right) => right.total - left.total || left.name.localeCompare(right.name));

  return {
    rows,
    likes: rows.reduce((total, row) => total + row.likes, 0),
    replies: rows.reduce((total, row) => total + row.replies, 0),
    reposts: rows.reduce((total, row) => total + row.reposts, 0),
    total: rows.reduce((total, row) => total + row.total, 0),
  };
}

/** What the queue did in the window: published per local day, plus the two states still waiting. */
function publishingFigures(posts: SocialPost[], from: number, now: number): SocialAnalytics['publishing'] {
  const perDay = new Map<string, number>();
  let published = 0;

  for (const post of posts) {
    const stamp = within(post.publishedAt, from, now);
    if (stamp === undefined) continue;
    published += 1;
    // A *local* day, because "how much went out on Tuesday" is a human question.
    const date = new Date(stamp).toLocaleDateString('en-CA');
    perDay.set(date, (perDay.get(date) ?? 0) + 1);
  }

  return {
    byDay: [...perDay.entries()]
      .map(([date, count]) => ({ date, posts: count }))
      .sort((left, right) => left.date.localeCompare(right.date)),
    published,
    // The queue's two waiting states are *current*, not windowed: a draft saved last year is still one.
    scheduled: posts.filter((post) => post.status === 'scheduled').length,
    drafts: posts.filter((post) => post.status === 'draft').length,
  };
}

/** Inbound volume: totals, the mix of kinds, and a local weekday × hour grid. */
function inboundFigures(items: SocialInboundItem[], from: number, now: number): SocialAnalytics['inbound'] {
  const inWindow = items.filter((item) => within(item.receivedAt, from, now) !== undefined);

  const byKind: Record<string, number> = {};
  const cells = new Map<string, SocialInboundHeatmapCell>();

  for (const item of inWindow) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;

    const at = new Date(item.receivedAt);
    if (Number.isNaN(at.getTime())) continue;
    const weekday = at.getDay();
    const hour = at.getHours();
    const key = `${weekday}:${hour}`;
    const cell = cells.get(key);
    if (cell) cell.count += 1;
    else cells.set(key, { weekday, hour, count: 1 });
  }

  const heatmap = [...cells.values()].sort((left, right) => right.count - left.count);
  const peak = heatmap[0];

  return {
    total: inWindow.length,
    unread: inWindow.filter((item) => !item.read).length,
    byKind,
    heatmap,
    ...(peak ? { peak } : {}),
  };
}
