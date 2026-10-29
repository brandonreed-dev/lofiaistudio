import { describe, expect, it } from 'vitest';
import type { SocialAccount, SocialInboundItem, SocialMetricsSnapshot, SocialPost } from '@lofiaistudio/shared';
import {
  buildSocialAnalytics,
  parseAnalyticsWindow,
  SOCIAL_ANALYTICS_LIMITS,
  windowStart,
  type SocialAnalyticsInput,
} from './socialAnalyticsService.js';

/**
 * The Analytics figures.
 *
 * Pure, so each of the four honesty rules gets a case that fails if the rule is dropped: a gap stays a
 * gap, one point is not a trend, counts are never turned into rates, and a chart of published days is
 * sparse rather than zero-filled.
 */

const NOW = new Date('2026-10-29T12:00:00.000Z');

function account(overrides: Partial<SocialAccount> = {}): SocialAccount {
  return {
    id: 'a1',
    platform: 'bluesky',
    name: 'LoFi',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  } as SocialAccount;
}

function snapshot(id: string, capturedAt: string, followers: number, accountId = 'a1'): SocialMetricsSnapshot {
  return { id, accountId, capturedAt, followers };
}

function post(overrides: Partial<SocialPost> = {}): SocialPost {
  return {
    id: 'p1',
    name: 'Release notes',
    body: 'v0.2',
    targetAccountIds: ['a1'],
    status: 'published',
    publishedAt: '2026-10-20T09:00:00.000Z',
    results: [
      {
        accountId: 'a1',
        status: 'published',
        externalId: 'at://post-1',
        at: '2026-10-20T09:00:00.000Z',
        engagement: { likes: 10, replies: 2, reposts: 1 },
      },
    ],
    origin: 'composer',
    createdAt: '2026-10-20T08:00:00.000Z',
    updatedAt: '2026-10-20T08:00:00.000Z',
    ...overrides,
  } as SocialPost;
}

function inbound(id: string, receivedAt: string, overrides: Partial<SocialInboundItem> = {}): SocialInboundItem {
  return {
    id,
    accountId: 'a1',
    platformMessageId: `m-${id}`,
    kind: 'reply',
    author: 'Priya',
    body: 'hi',
    receivedAt,
    read: false,
    ...overrides,
  };
}

function build(input: Partial<SocialAnalyticsInput> = {}, windowDays = 30) {
  return buildSocialAnalytics(
    { accounts: [account()], posts: [], inbound: [], snapshots: [], ...input },
    { now: NOW, windowDays },
  );
}

describe('parseAnalyticsWindow', () => {
  it('accepts the three offered windows, as numbers or query strings', () => {
    expect(parseAnalyticsWindow(30)).toBe(30);
    expect(parseAnalyticsWindow('90')).toBe(90);
    expect(parseAnalyticsWindow('180')).toBe(180);
  });

  it('falls back to thirty days rather than erroring on anything else', () => {
    // A stale `?window=7` bookmark is not a client bug, and the payload states the window it answered.
    expect(parseAnalyticsWindow('7')).toBe(30);
    expect(parseAnalyticsWindow(undefined)).toBe(30);
    expect(parseAnalyticsWindow('weekly')).toBe(30);
  });
});

describe('windowStart', () => {
  it('opens one window-length before now', () => {
    expect(windowStart(NOW, 30)).toBe(NOW.getTime() - 30 * 86_400_000);
  });
});

describe('followers', () => {
  it('plots recorded snapshots in order and reports the change across them', () => {
    const figures = build({
      snapshots: [snapshot('s2', '2026-10-20T00:00:00.000Z', 1300), snapshot('s1', '2026-10-02T00:00:00.000Z', 1200)],
    }).followers;

    expect(figures.series[0]?.points.map((point) => point.followers)).toEqual([1200, 1300]);
    expect(figures.series[0]?.change).toBe(100);
    expect(figures.current).toBe(1300);
    expect(figures.netChange).toBe(100);
    expect(figures.accountsWithHistory).toBe(1);
  });

  it('refuses to call one point a trend', () => {
    const figures = build({ snapshots: [snapshot('s1', '2026-10-20T00:00:00.000Z', 1300)] }).followers;

    // The point is plotted, the change is absent, and the net change counts nothing.
    expect(figures.series[0]?.points).toHaveLength(1);
    expect(figures.series[0]?.change).toBeUndefined();
    expect(figures.current).toBe(1300);
    expect(figures.netChange).toBe(0);
    expect(figures.accountsWithHistory).toBe(0);
  });

  it('leaves a gap where a snapshot is missing instead of interpolating one', () => {
    const figures = build({
      snapshots: [snapshot('s1', '2026-10-02T00:00:00.000Z', 1200), snapshot('s2', '2026-10-26T00:00:00.000Z', 1400)],
    }).followers;

    // Two points, three and a half weeks apart: the chart draws a line between them, and no point is
    // invented in between.
    expect(figures.series[0]?.points).toHaveLength(2);
  });

  it('excludes snapshots outside the window', () => {
    const figures = build(
      {
        snapshots: [
          snapshot('old', '2026-06-01T00:00:00.000Z', 900),
          snapshot('new', '2026-10-20T00:00:00.000Z', 1300),
        ],
      },
      30,
    ).followers;

    expect(figures.series[0]?.points).toHaveLength(1);
    expect(figures.series[0]?.points[0]?.followers).toBe(1300);
  });

  it('ignores a snapshot with no follower count, which is what Reddit records', () => {
    const figures = build({
      accounts: [account({ id: 'r1', platform: 'reddit', name: 'Docs bot' })],
      snapshots: [{ id: 's1', accountId: 'r1', capturedAt: '2026-10-20T00:00:00.000Z' }],
    }).followers;

    expect(figures.series).toEqual([]);
    expect(figures.reportingAccounts).toBe(0);
    expect(figures.current).toBe(0);
  });
});

describe('engagement', () => {
  it('sums counts across targets and ranks the best post first', () => {
    const figures = build({
      posts: [
        post(),
        post({
          id: 'p2',
          name: 'Bigger',
          results: [
            {
              accountId: 'a1',
              status: 'published',
              at: '2026-10-25T09:00:00.000Z',
              engagement: { likes: 40, replies: 5, reposts: 3 },
            },
          ],
        }),
      ],
    }).engagement;

    expect(figures.rows.map((row) => row.postId)).toEqual(['p2', 'p1']);
    expect(figures.rows[0]).toMatchObject({ total: 48, reportingAccounts: 1 });
    expect(figures).toMatchObject({ likes: 50, replies: 7, reposts: 4, total: 61 });
  });

  it('counts a partial fan-out once per reporting target, and says how many reported', () => {
    const figures = build({
      posts: [
        post({
          status: 'partial',
          results: [
            {
              accountId: 'a1',
              status: 'published',
              at: '2026-10-20T09:00:00.000Z',
              engagement: { likes: 10, replies: 1, reposts: 0 },
            },
            { accountId: 'r1', status: 'failed', at: '2026-10-20T09:00:00.000Z', error: 'refused' },
          ],
        }),
      ],
    }).engagement;

    // The target that refused contributes nothing, and the row says only one target reported.
    expect(figures.rows[0]).toMatchObject({ total: 11, reportingAccounts: 1 });
  });

  it('excludes a post with no counts and one published outside the window', () => {
    const figures = build({
      posts: [
        post({ id: 'none', results: [{ accountId: 'a1', status: 'published', at: '2026-10-20T09:00:00.000Z' }] }),
        post({ id: 'old', publishedAt: '2026-01-01T09:00:00.000Z' }),
        post({ id: 'draft', status: 'draft', publishedAt: undefined }),
      ],
    }).engagement;

    // A count only appears when the platform gave one; the alternative is a `0` that looks measured.
    expect(figures.rows).toEqual([]);
    expect(figures.total).toBe(0);
  });
});

describe('publishing', () => {
  it('groups published posts by local day and leaves the empty days out', () => {
    const figures = build({
      posts: [
        post({ id: 'p1', publishedAt: '2026-10-20T09:00:00.000Z' }),
        post({ id: 'p2', publishedAt: '2026-10-20T18:00:00.000Z' }),
        post({ id: 'p3', publishedAt: '2026-10-22T09:00:00.000Z' }),
        post({ id: 'p4', status: 'scheduled', publishedAt: undefined }),
        post({ id: 'p5', status: 'draft', publishedAt: undefined }),
      ],
    }).publishing;

    expect(figures.byDay).toEqual([
      { date: '2026-10-20', posts: 2 },
      { date: '2026-10-22', posts: 1 },
    ]);
    expect(figures).toMatchObject({ published: 3, scheduled: 1, drafts: 1 });
  });

  it('counts the waiting states as current, not windowed', () => {
    const figures = build({
      posts: [
        post({ id: 'd1', status: 'draft', publishedAt: undefined, createdAt: '2025-01-01T00:00:00.000Z' }),
        post({ id: 's1', status: 'scheduled', publishedAt: undefined }),
      ],
    }).publishing;

    // A draft saved last year is still one draft; the window is about what went *out*.
    expect(figures).toMatchObject({ published: 0, drafts: 1, scheduled: 1 });
  });
});

describe('inbound', () => {
  it('counts the window, the unread share, the kinds and the busiest local hour', () => {
    const figures = build({
      inbound: [
        inbound('i1', '2026-10-27T09:15:00.000Z'),
        inbound('i2', '2026-10-27T09:45:00.000Z', { read: true }),
        inbound('i3', '2026-10-27T14:05:00.000Z', { kind: 'mention' }),
        inbound('old', '2026-01-01T09:00:00.000Z'),
      ],
    }).inbound;

    expect(figures.total).toBe(3);
    expect(figures.unread).toBe(2);
    expect(figures.byKind).toEqual({ reply: 2, mention: 1 });

    const sameHour = new Date('2026-10-27T09:15:00.000Z');
    expect(figures.heatmap[0]).toMatchObject({ weekday: sameHour.getDay(), hour: sameHour.getHours() });
    // Three items, two of them in the same local hour.
    expect(figures.peak?.count).toBe(2);
  });

  it('reports no peak at all when nothing arrived', () => {
    const figures = build().inbound;

    expect(figures).toMatchObject({ total: 0, unread: 0, heatmap: [] });
    expect(figures.peak).toBeUndefined();
  });
});

describe('the payload', () => {
  it('states its window, its instant, and what it does not measure', () => {
    const analytics = build({}, 90);

    expect(analytics.windowDays).toBe(90);
    expect(analytics.generatedAt).toBe(NOW.toISOString());
    // The limits travel with the numbers, so the panel cannot show a figure without them.
    expect(analytics.limits).toEqual([...SOCIAL_ANALYTICS_LIMITS]);
    expect(analytics.limits.some((line) => line.includes('Impressions'))).toBe(true);
  });

  it('answers the same shape with nothing recorded at all', () => {
    const analytics = build({ accounts: [], posts: [], inbound: [], snapshots: [] });

    expect(analytics.followers).toMatchObject({ series: [], current: 0, netChange: 0, accountsWithHistory: 0 });
    expect(analytics.engagement.rows).toEqual([]);
    expect(analytics.publishing.byDay).toEqual([]);
    expect(analytics.inbound.heatmap).toEqual([]);
  });
});
