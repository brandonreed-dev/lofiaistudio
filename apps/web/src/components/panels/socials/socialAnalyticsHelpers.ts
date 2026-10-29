import type {
  SocialAnalytics,
  SocialEngagementRow,
  SocialFollowerSeries,
  SocialInboundHeatmapCell,
} from '@lofiaistudio/shared';
import { downloadBlob } from '@/lib/services/downloadFile';
import { formatCount } from './socialsHelpers';
import type { SocialsKpi } from './types';

/**
 * The Analytics tab's pure logic.
 *
 * The rules mirror the server's (`socialAnalyticsService.ts`), because a figure the panel rounds into
 * something better than the data supports is a lie told in the last mile:
 *
 *  - **A dot is a point.** The growth path is drawn from recorded snapshots; a series with one point
 *    gets a dot and a sentence, never a flat line.
 *  - **A change needs two points**, and its caption says how many accounts it covers.
 *  - **No rates.** The engagement figure is a count, and the panel says so in words rather than
 *    offering a percentage of a denominator nobody measured.
 */

/** `+120`, `−40`, `0` — a signed count, with a real minus sign for a negative. */
export function signedCount(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  return `${value > 0 ? '+' : '−'}${formatCount(Math.abs(value))}`;
}

/**
 * The four figures above the charts.
 *
 * Each carries its coverage in the caption, which is why the panel can show a small number without
 * implying the whole audience was measured.
 */
export function analyticsKpis(analytics: SocialAnalytics): SocialsKpi[] {
  const { followers, engagement, publishing } = analytics;

  return [
    {
      id: 'audience-now',
      label: 'Audience',
      value: followers.reportingAccounts > 0 ? formatCount(followers.current) : '—',
      caption:
        followers.reportingAccounts === 0
          ? 'No account has reported a follower count yet.'
          : `Latest snapshot from ${followers.reportingAccounts} account${followers.reportingAccounts === 1 ? '' : 's'}`,
      tone: 'accent',
    },
    {
      id: 'audience-change',
      label: `Net change · ${analytics.windowDays}d`,
      value: followers.accountsWithHistory === 0 ? '—' : signedCount(followers.netChange),
      caption:
        followers.accountsWithHistory === 0
          ? 'Needs two snapshots to describe a direction.'
          : `Across ${followers.accountsWithHistory} account${followers.accountsWithHistory === 1 ? '' : 's'} with history`,
      tone: followers.netChange < 0 ? 'amber' : 'green',
    },
    {
      id: 'engagement',
      label: 'Engagement',
      // A count, never a rate: there are no impressions to divide by.
      value: engagement.rows.length > 0 ? formatCount(engagement.total) : '—',
      caption:
        engagement.rows.length === 0
          ? 'No published post has reported a count yet.'
          : `${engagement.rows.length} post${engagement.rows.length === 1 ? '' : 's'} · raw counts`,
      tone: 'blue',
    },
    {
      id: 'published',
      label: `Published · ${analytics.windowDays}d`,
      value: String(publishing.published),
      caption: `${publishing.scheduled} queued · ${publishing.drafts} draft${publishing.drafts === 1 ? '' : 's'}`,
      tone: 'muted',
    },
  ];
}
/** A polyline through recorded points, in the chart's own coordinate space. */
export interface FollowerPath {
  /** `M x,y L x,y …` for the line. */
  line: string;
  /** The same points closed to the baseline, for the fill under it. */
  area: string;
  points: { x: number; y: number; followers: number; at: string }[];
  min: number;
  max: number;
}

/**
 * Map a series onto the chart, or `undefined` when there is nothing a line could honestly show.
 *
 * **One point returns `undefined` on purpose.** A single snapshot drawn as a line is a flat line: a
 * shape that says "stable" about a period that was never measured.
 */
export function followerPath(series: SocialFollowerSeries, width: number, height: number): FollowerPath | undefined {
  if (series.points.length < 2) return undefined;

  const times = series.points.map((point) => Date.parse(point.at));
  const values = series.points.map((point) => point.followers);
  const from = Math.min(...times);
  const to = Math.max(...times);
  const min = Math.min(...values);
  const max = Math.max(...values);

  // A perfectly flat series has no range; dividing by it would put every point at `NaN`.
  const timeSpan = to - from || 1;
  const valueSpan = max - min || 1;
  const pad = height * 0.12;

  const mapped = series.points.map((point, index) => {
    const x = ((times[index]! - from) / timeSpan) * width;
    const y = height - pad - ((point.followers - min) / valueSpan) * (height - pad * 2);
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      followers: point.followers,
      at: point.at,
    };
  });

  const line = mapped.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ');
  const area = `${line} L${mapped[mapped.length - 1]!.x},${height} L${mapped[0]!.x},${height} Z`;

  return { line, area, points: mapped, min, max };
}

/** A 7 × 24 grid of inbound counts, filled from the sparse cells the server sends. */
export function heatmapGrid(cells: SocialInboundHeatmapCell[]): { grid: number[][]; max: number } {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  let max = 0;

  for (const cell of cells) {
    if (cell.weekday < 0 || cell.weekday > 6 || cell.hour < 0 || cell.hour > 23) continue;
    grid[cell.weekday]![cell.hour] = cell.count;
    if (cell.count > max) max = cell.count;
  }

  return { grid, max };
}

/** `Tuesday 09:00` — the busiest hour, in words, for the heatmap's caption. */
export function describeCell(cell: { weekday: number; hour: number }): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `${days[cell.weekday] ?? 'Unknown day'} ${String(cell.hour).padStart(2, '0')}:00`;
}

/** The mix of kinds as `2 replies · 1 mention`, in a stable order. */
export function describeKinds(byKind: Record<string, number>): string {
  const order = ['reply', 'mention', 'comment', 'dm'];
  const labels: Record<string, string> = {
    reply: 'replies',
    mention: 'mentions',
    comment: 'comments',
    dm: 'messages',
  };

  return Object.entries(byKind)
    .sort(([left], [right]) => (order.indexOf(left) + 1 || 99) - (order.indexOf(right) + 1 || 99))
    .map(([kind, count]) => `${count} ${labels[kind] ?? kind}`)
    .join(' · ');
}

/**
 * The top posts as CSV.
 *
 * Serialised from the rows **the table is showing**, so the file and the screen cannot disagree — the
 * bug the Activity export was written to avoid.
 */
export function topPostsCsv(rows: SocialEngagementRow[]): string {
  const cell = (value: unknown) => {
    const text = value === undefined || value === null ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const header = ['post_id', 'name', 'published_at', 'likes', 'replies', 'reposts', 'total', 'reporting_accounts'];
  const lines = rows.map((row) =>
    [row.postId, row.name, row.publishedAt ?? '', row.likes, row.replies, row.reposts, row.total, row.reportingAccounts]
      .map(cell)
      .join(','),
  );

  return [header.join(','), ...lines].join('\n');
}

/** Download the rows on screen, with the window in the filename. */
export function downloadTopPosts(rows: SocialEngagementRow[], windowDays: number): void {
  downloadBlob(
    topPostsCsv(rows),
    'text/csv',
    // Colons are illegal in Windows filenames, and an ISO timestamp has two.
    `social-top-posts-${windowDays}d-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`,
  );
}
