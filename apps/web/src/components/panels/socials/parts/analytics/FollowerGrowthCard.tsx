import type { SocialFollowerSeries } from '@lofiaistudio/shared';
import { card } from '../shared/buttons';
import { TONE_CLASS } from '../../socialsCatalog';
import { followerPath, signedCount } from '../../socialAnalyticsHelpers';
import { formatCount } from '../../socialsHelpers';

/**
 * Audience growth, per account.
 *
 * **Drawn from recorded snapshots only.** A series with one point renders as a dot and a sentence, not
 * as a flat line: the flat line would claim the audience was stable across a period nothing measured.
 * The `<title>` on each dot carries the exact figure, which is what makes the chart readable without a
 * hover tooltip the tests could not reach.
 */
export function FollowerGrowthCard({
  series,
  windowDays,
  accountsWithHistory,
}: {
  series: SocialFollowerSeries[];
  windowDays: number;
  accountsWithHistory: number;
}) {
  const width = 520;
  const height = 130;

  return (
    <section className={`${card} p-4`} aria-label="Audience growth">
      <header className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h2 className="text-[13.5px] font-semibold">Audience growth</h2>
          <p className="text-[11.5px] text-[var(--text-3)]">
            Recorded snapshots over {windowDays} days · {accountsWithHistory} account
            {accountsWithHistory === 1 ? '' : 's'} with two or more points
          </p>
        </div>
      </header>

      {series.length === 0 ? (
        <p className="py-8 text-center text-[12.5px] text-[var(--text-3)]">
          No account has reported a follower count yet. Bluesky reports one; Reddit reports karma.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {series.map((entry) => (
            <FollowerSeriesRow key={entry.accountId} series={entry} width={width} height={height} />
          ))}
        </div>
      )}
    </section>
  );
}

/** One account's line, its two ends, and its change. */
function FollowerSeriesRow({ series, width, height }: { series: SocialFollowerSeries; width: number; height: number }) {
  const path = followerPath(series, width, height);
  const latest = series.points[series.points.length - 1]!;
  const tone = typeof series.change === 'number' && series.change < 0 ? 'amber' : 'green';

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <span className="text-[12.5px] font-semibold text-[var(--text-0)]">{series.name}</span>
        <span className="text-[11.5px] text-[var(--text-3)]">{formatCount(latest.followers)}</span>
        {typeof series.change === 'number' ? (
          <span className={`text-[11.5px] font-semibold ${TONE_CLASS[tone].text}`}>
            {signedCount(series.change)} over {series.points.length} snapshots
          </span>
        ) : (
          // One snapshot is a fact, not a trend, and the caption says which it is.
          <span className="text-[11.5px] text-[var(--text-3)]">one snapshot so far — a change needs two</span>
        )}
      </div>

      {path ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label={`${series.name}: ${series.points.length} recorded snapshots from ${formatCount(path.min)} to ${formatCount(path.max)}`}
          className="block"
        >
          <path d={path.area} fill="var(--accent)" opacity={0.12} />
          <path d={path.line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
          {path.points.map((point) => (
            <circle key={point.at} cx={point.x} cy={point.y} r={3} fill="var(--accent)">
              <title>{`${new Date(point.at).toLocaleString()} · ${point.followers}`}</title>
            </circle>
          ))}
        </svg>
      ) : (
        <p className="text-[11.5px] text-[var(--text-3)]" data-testid="social-analytics-single-point">
          Only one point recorded, so there is no line to draw — the next sync adds the second.
        </p>
      )}
    </div>
  );
}
