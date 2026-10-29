import type { SocialAnalytics, SocialAnalyticsWindow } from '@lofiaistudio/shared';
import { EmptyState } from '@/components/ui';
import { btnGhost, btnSecondary } from '../shared/buttons';
import { analyticsWindowOptions } from '../../socialsPanelHelpers';
import { FollowerGrowthCard } from './FollowerGrowthCard';
import { InboundHeatmapCard } from './InboundHeatmapCard';
import { TopPostsCard } from './TopPostsCard';

/**
 * The Analytics tab.
 *
 * Three cards and a strip of limits. **The limits are not a footnote** — they travel in the payload and
 * are printed in full, because the mock this panel was designed from promises impressions, an
 * engagement *rate*, conversions and sentiment, and none of those are in either API this build can
 * reach. A panel that quietly omitted them would read as a panel that forgot.
 */
export function AnalyticsTab({
  analytics,
  windowDays,
  isLoading,
  error,
  onWindow,
  onRetry,
}: {
  analytics: SocialAnalytics | undefined;
  windowDays: SocialAnalyticsWindow;
  isLoading: boolean;
  error?: string;
  onWindow: (window: SocialAnalyticsWindow) => void;
  onRetry: () => void;
}) {
  if (error) {
    return (
      <EmptyState
        title="Could not read the analytics"
        subtitle={error}
        action={
          <button type="button" className={btnSecondary} onClick={onRetry}>
            Retry
          </button>
        }
      />
    );
  }

  if (isLoading || !analytics) {
    return <div className="py-10 text-center text-[13px] text-[var(--text-3)]">Reading the figures…</div>;
  }

  const empty =
    analytics.followers.series.length === 0 &&
    analytics.engagement.rows.length === 0 &&
    analytics.inbound.total === 0 &&
    analytics.publishing.published === 0;

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Analytics window" className="flex items-center gap-1">
        {analyticsWindowOptions().map((option) => (
          <button
            key={option.value}
            type="button"
            className={option.value === windowDays ? btnSecondary : btnGhost}
            aria-pressed={option.value === windowDays}
            onClick={() => onWindow(option.value)}
          >
            {option.label}
          </button>
        ))}
        <span className="ml-2 text-[11.5px] text-[var(--text-3)]">
          Every figure is a count of something recorded in this window.
        </span>
      </div>

      {empty ? (
        <EmptyState
          title="Nothing to measure yet"
          subtitle="Sync the accounts to record an audience snapshot and pull the feed. A chart of a fortnight without a sync is a gap, not a flat month."
        />
      ) : (
        <>
          <FollowerGrowthCard
            series={analytics.followers.series}
            windowDays={analytics.windowDays}
            accountsWithHistory={analytics.followers.accountsWithHistory}
          />
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <TopPostsCard engagement={analytics.engagement} windowDays={analytics.windowDays} />
            <InboundHeatmapCard inbound={analytics.inbound} />
          </div>
        </>
      )}

      <ul className="mt-1 list-disc pl-5 text-[11.5px] leading-relaxed text-[var(--text-3)]">
        {analytics.limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </div>
  );
}
