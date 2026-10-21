import type { ActivityBucket } from '../types';

export interface ActivityChartSegment {
  id: string;
  label: string;
  color: string;
  values: number[];
}

const WIDTH = 760;
const HEIGHT = 220;
const PAD_LEFT = 40;
const PAD_TOP = 8;
const PAD_BOTTOM = 22;

/**
 * The stacked bars, as plain SVG.
 *
 * Pointer clicks zoom into a bucket; the card's Data table carries the same
 * action as a real button, which is what makes the interaction reachable by
 * keyboard. The chart itself is `role="img"` and is not a tab stop.
 */
export function ActivityChart({
  buckets,
  segments,
  onSelectBucket,
}: {
  buckets: ActivityBucket[];
  segments: ActivityChartSegment[];
  onSelectBucket: (bucket: ActivityBucket) => void;
}) {
  const totals = buckets.map((_, index) => segments.reduce((sum, segment) => sum + (segment.values[index] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const plotWidth = WIDTH - PAD_LEFT;
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const barWidth = buckets.length > 0 ? plotWidth / buckets.length : plotWidth;
  const y = (value: number) => PAD_TOP + plotHeight - (value / max) * plotHeight;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width="100%"
      role="img"
      aria-label="Events per bucket, stacked by the selected grouping"
      className="block touch-none"
    >
      {[0, 1, 2, 3, 4].map((step) => {
        const value = (max / 4) * step;
        const lineY = y(value);
        return (
          <g key={step}>
            <line x1={PAD_LEFT} x2={WIDTH} y1={lineY} y2={lineY} stroke="var(--border-c)" strokeWidth={1} />
            <text x={PAD_LEFT - 6} y={lineY + 4} textAnchor="end" fontSize={10} fill="var(--text-2)">
              {Math.round(value)}
            </text>
          </g>
        );
      })}

      {buckets.map((bucket, index) => {
        let base = HEIGHT - PAD_BOTTOM;
        const x = PAD_LEFT + index * barWidth + barWidth * 0.14;
        return (
          <g key={`${bucket.start.toISOString()}-${index}`}>
            {segments.map((segment) => {
              const value = segment.values[index] ?? 0;
              if (value <= 0) return null;
              const height = (value / max) * plotHeight;
              base -= height;
              return (
                <rect
                  key={segment.id}
                  x={x}
                  y={base}
                  width={Math.max(1, barWidth * 0.72)}
                  height={Math.max(0, height)}
                  fill={segment.color}
                  rx={2}
                  className="cursor-pointer"
                  onClick={() => onSelectBucket(bucket)}
                >
                  <title>{`${bucket.label} · ${segment.label}: ${value}`}</title>
                </rect>
              );
            })}
            {(buckets.length <= 14 || index % 3 === 0) && (
              <text x={x + barWidth * 0.36} y={HEIGHT - 6} textAnchor="middle" fontSize={10} fill="var(--text-2)">
                {bucket.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
