import { describe, expect, it, vi } from 'vitest';
import type {
  SocialAnalytics,
  SocialEngagementRow,
  SocialFollowerSeries,
  SocialInboundHeatmapCell,
} from '@lofiaistudio/shared';
import {
  analyticsKpis,
  describeCell,
  describeKinds,
  downloadTopPosts,
  followerPath,
  heatmapGrid,
  signedCount,
  topPostsCsv,
} from './socialAnalyticsHelpers';

/**
 * The Analytics tab's derivations.
 *
 * The three cases that matter are the ones a chart can lie with: a single point drawn as a trend, a
 * flat series divided by a zero range, and a CSV that does not match the table.
 */

function series(points: { at: string; followers: number }[]): SocialFollowerSeries {
  return {
    accountId: 'a1',
    platform: 'bluesky',
    name: 'LoFi',
    points,
    ...(points.length >= 2 ? { change: points[points.length - 1]!.followers - points[0]!.followers } : {}),
  };
}

function analytics(overrides: Partial<SocialAnalytics> = {}): SocialAnalytics {
  return {
    windowDays: 30,
    generatedAt: '2026-10-29T12:00:00.000Z',
    followers: { series: [], current: 0, netChange: 0, accountsWithHistory: 0, reportingAccounts: 0 },
    engagement: { rows: [], likes: 0, replies: 0, reposts: 0, total: 0 },
    publishing: { byDay: [], published: 0, scheduled: 0, drafts: 0 },
    inbound: { total: 0, unread: 0, byKind: {}, heatmap: [] },
    limits: ['a limit'],
    ...overrides,
  };
}

describe('signedCount', () => {
  it('signs a change and uses a real minus sign', () => {
    expect(signedCount(120)).toBe('+120');
    expect(signedCount(-40)).toBe('−40');
    expect(signedCount(1200)).toBe('+1.2k');
    // A real zero is a measurement, not a dash.
    expect(signedCount(0)).toBe('0');
  });
});
describe('analyticsKpis', () => {
  it('reads a dash, with a reason, when nothing has been recorded', () => {
    const [audience, change, engagement] = analyticsKpis(analytics());

    expect(audience).toMatchObject({ value: '—', caption: 'No account has reported a follower count yet.' });
    expect(change).toMatchObject({ value: '—' });
    expect(change?.caption).toBe('Needs two snapshots to describe a direction.');
    expect(engagement).toMatchObject({ value: '—' });
  });

  it('states the coverage of each figure rather than only its value', () => {
    const rows: SocialEngagementRow[] = [
      { postId: 'p1', name: 'Release notes', likes: 10, replies: 2, reposts: 1, total: 13, reportingAccounts: 1 },
    ];
    const kpis = analyticsKpis(
      analytics({
        followers: {
          series: [series([])],
          current: 1300,
          netChange: 100,
          accountsWithHistory: 1,
          reportingAccounts: 1,
        },
        engagement: { rows, likes: 10, replies: 2, reposts: 1, total: 13 },
        publishing: { byDay: [{ date: '2026-10-20', posts: 1 }], published: 1, scheduled: 2, drafts: 0 },
      }),
    );

    expect(kpis[0]).toMatchObject({ value: '1.3k', caption: 'Latest snapshot from 1 account' });
    expect(kpis[1]).toMatchObject({ value: '+100', caption: 'Across 1 account with history', tone: 'green' });
    // A count, and the caption says so — never a rate.
    expect(kpis[2]).toMatchObject({ value: '13', caption: '1 post · raw counts' });
    expect(kpis[3]).toMatchObject({ value: '1', caption: '2 queued · 0 drafts' });
  });

  it('marks a shrinking audience amber rather than green', () => {
    const kpis = analyticsKpis(
      analytics({
        followers: {
          series: [series([])],
          current: 900,
          netChange: -100,
          accountsWithHistory: 1,
          reportingAccounts: 1,
        },
      }),
    );

    expect(kpis[1]).toMatchObject({ value: '−100', tone: 'amber' });
  });
});

describe('followerPath', () => {
  it('draws a line through the recorded points and keeps the range', () => {
    const path = followerPath(
      series([
        { at: '2026-10-01T00:00:00.000Z', followers: 1200 },
        { at: '2026-10-15T00:00:00.000Z', followers: 1300 },
      ]),
      100,
      100,
    );

    expect(path?.points).toHaveLength(2);
    expect(path?.min).toBe(1200);
    expect(path?.max).toBe(1300);
    // The first point sits at the left edge, the last at the right.
    expect(path?.points[0]?.x).toBe(0);
    expect(path?.points[1]?.x).toBe(100);
    // Higher followers means a smaller y: the later point is nearer the top.
    expect(path?.points[1]!.y).toBeLessThan(path?.points[0]!.y);
    expect(path?.line.startsWith('M')).toBe(true);
  });

  it('refuses to draw a single point as a line', () => {
    // A flat line would claim the audience was stable across a period nothing measured.
    expect(followerPath(series([{ at: '2026-10-01T00:00:00.000Z', followers: 1200 }]), 100, 100)).toBeUndefined();
    expect(followerPath(series([]), 100, 100)).toBeUndefined();
  });

  it('does not divide by a zero range when the audience did not move', () => {
    const path = followerPath(
      series([
        { at: '2026-10-01T00:00:00.000Z', followers: 1200 },
        { at: '2026-10-15T00:00:00.000Z', followers: 1200 },
      ]),
      100,
      100,
    );

    expect(path?.points.every((point) => Number.isFinite(point.y))).toBe(true);
  });
});

describe('heatmapGrid', () => {
  const cells: SocialInboundHeatmapCell[] = [
    { weekday: 2, hour: 9, count: 4 },
    { weekday: 2, hour: 10, count: 2 },
    { weekday: 5, hour: 0, count: 1 },
  ];

  it('fills a 7 by 24 grid and reports the busiest cell', () => {
    const { grid, max } = heatmapGrid(cells);

    expect(grid).toHaveLength(7);
    expect(grid[0]).toHaveLength(24);
    expect(grid[2]?.[9]).toBe(4);
    expect(grid[5]?.[0]).toBe(1);
    expect(grid[0]?.[0]).toBe(0);
    expect(max).toBe(4);
  });

  it('ignores a cell the grid cannot hold rather than writing out of bounds', () => {
    const { max } = heatmapGrid([{ weekday: 9, hour: 3, count: 99 }]);

    expect(max).toBe(0);
  });

  it('names a day and an hour in words', () => {
    expect(describeCell({ weekday: 2, hour: 9 })).toBe('Tuesday 09:00');
    // An hour the clock cannot produce still reads rather than printing `undefined`.
    expect(describeCell({ weekday: 9, hour: 7 })).toContain('07:00');
  });
});

describe('describeKinds', () => {
  it('orders the kinds and pluralises them', () => {
    expect(describeKinds({ dm: 1, reply: 2, mention: 1 })).toBe('2 replies · 1 mentions · 1 messages');
    expect(describeKinds({})).toBe('');
  });
});

describe('the top-posts export', () => {
  const rows: SocialEngagementRow[] = [
    {
      postId: 'p1',
      name: 'Release notes, and a comma',
      publishedAt: '2026-10-20T09:00:00.000Z',
      likes: 10,
      replies: 2,
      reposts: 1,
      total: 13,
      reportingAccounts: 1,
    },
  ];

  it('serialises exactly the rows on screen, quoting what needs quoting', () => {
    const csv = topPostsCsv(rows);
    const [header, line] = csv.split('\n');

    expect(header).toBe('post_id,name,published_at,likes,replies,reposts,total,reporting_accounts');
    expect(line).toContain('"Release notes, and a comma"');
    expect(line).toContain('2026-10-20T09:00:00.000Z');
  });

  it('leaves the published cell empty for a post with no publish time, and still writes the header alone', () => {
    // An empty cell, not `undefined` printed into a spreadsheet.
    expect(topPostsCsv([{ ...rows[0]!, publishedAt: undefined }])).toContain(',,10,2,1,13,1');
    expect(topPostsCsv([])).toBe('post_id,name,published_at,likes,replies,reposts,total,reporting_accounts');
  });

  it('hands the CSV to one download, named for the window', () => {
    const create = vi.fn(() => 'blob:url');
    const revoke = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = create as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revoke as unknown as typeof URL.revokeObjectURL;

    try {
      const clicked: string[] = [];
      const originalClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
        clicked.push(this.download);
      };
      try {
        downloadTopPosts(rows, 90);
      } finally {
        HTMLAnchorElement.prototype.click = originalClick;
      }

      expect(clicked[0]).toMatch(/^social-top-posts-90d-.*\.csv$/);
      expect(revoke).toHaveBeenCalled();
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });
});
