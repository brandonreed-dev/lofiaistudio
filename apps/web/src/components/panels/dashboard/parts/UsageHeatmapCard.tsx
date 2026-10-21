import { CalendarClock } from 'lucide-react';
import type { DashboardMetrics } from '@lofiaistudio/shared';
import { heatmapPeak } from '../dashboardHelpers';
import { DashboardCard } from './shared/DashboardCard';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const HOUR_LABELS = [0, 3, 6, 9, 12, 15, 18, 21] as const;

function hourLabel(hour: number): string {
  return `${hour % 12 || 12}${hour < 12 ? 'a' : 'p'}`;
}

/** Requests by local weekday × hour, from the metrics heatmap. */
export function UsageHeatmapCard({
  metrics,
  className,
}: {
  metrics?: DashboardMetrics | undefined;
  className?: string;
}) {
  const counts = metrics?.heatmap.counts ?? [];
  const max = metrics?.heatmap.max ?? 0;
  const peak = heatmapPeak(counts);

  return (
    <DashboardCard title="Usage by hour × weekday" icon={<CalendarClock />} className={className}>
      {max === 0 ? (
        <div className="py-6 text-center text-xs text-[var(--text-2)]">No requests recorded in this period.</div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <div
              className="grid items-center gap-[2px]"
              style={{ gridTemplateColumns: `30px repeat(24, minmax(8px, 1fr))` }}
              role="img"
              aria-label={`Requests by weekday and hour. Peak: ${peak.label}.`}
            >
              <div />
              {HOUR_LABELS.map((hour) => (
                <div key={hour} className="text-[10px] text-[var(--text-2)]" style={{ gridColumn: 'span 3' }}>
                  {hourLabel(hour)}
                </div>
              ))}
              {DAYS.map((day, dayIndex) => (
                <div key={day} className="contents">
                  <div className="text-[10px] text-[var(--text-2)]">{day}</div>
                  {(counts[dayIndex] ?? []).map((count, hour) => (
                    <div
                      key={`${day}-${hour}`}
                      title={`${day} ${hourLabel(hour)}: ${count} request${count === 1 ? '' : 's'}`}
                      className="rounded-[3px]"
                      style={{
                        aspectRatio: '1',
                        background: 'var(--accent)',
                        opacity: 0.06 + (count / max) * 0.94,
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <p className="mt-2 text-[11px] text-[var(--text-2)]">
            Peak window: <strong>{peak.label}</strong> · {peak.count} request{peak.count === 1 ? '' : 's'}.
          </p>
        </>
      )}
    </DashboardCard>
  );
}
