import type { DashboardMetrics, Modality } from '@lofiaistudio/shared';
import { MODALITY_META } from '../dashboardCatalog';
import { formatMetricValue } from '../dashboardHelpers';
import type { DashboardMetric } from '../types';

const WIDTH = 760;
const HEIGHT = 230;
const PAD_LEFT = 44;
const PAD_BOTTOM = 22;
const PAD_TOP = 8;

/**
 * The stacked usage bars, as a pure SVG.
 *
 * Deliberately dumb: it receives the metric and the visible modalities and draws
 * them. The card owns the metric switch, legend, empty state and data table, so
 * this component has nothing to invent.
 */
export function UsageChart({
  metrics,
  metric,
  visible,
  compare,
}: {
  metrics: DashboardMetrics;
  metric: DashboardMetric;
  visible: Modality[];
  compare: boolean;
}) {
  const labels = metrics.window.labels;
  const totals = labels.map((_, index) =>
    visible.reduce((sum, modality) => sum + (metrics.series[metric][modality]?.[index] ?? 0), 0),
  );
  const previousTotals = labels.map((_, index) =>
    visible.reduce((sum, modality) => sum + (metrics.previousSeries[metric][modality]?.[index] ?? 0), 0),
  );
  const max = Math.max(1, ...totals, ...(compare ? previousTotals : [0]));
  const plotWidth = WIDTH - PAD_LEFT;
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const barWidth = labels.length > 0 ? plotWidth / labels.length : plotWidth;
  const y = (value: number) => PAD_TOP + plotHeight - (value / max) * plotHeight;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width="100%"
      role="img"
      aria-label={`Usage per ${metrics.window.bucket} for the selected range, stacked by modality`}
    >
      {[0, 1, 2, 3, 4].map((step) => {
        const value = (max / 4) * step;
        const lineY = y(value);
        return (
          <g key={step}>
            <line x1={PAD_LEFT} x2={WIDTH} y1={lineY} y2={lineY} stroke="var(--border-c)" strokeWidth={1} />
            <text x={PAD_LEFT - 6} y={lineY + 4} textAnchor="end" fontSize={10} fill="var(--text-2)">
              {formatMetricValue(value, metric)}
            </text>
          </g>
        );
      })}

      {labels.map((label, index) => {
        let base = HEIGHT - PAD_BOTTOM;
        const x = PAD_LEFT + index * barWidth + barWidth * 0.16;
        return (
          <g key={`${label}-${index}`}>
            {visible.map((modality) => {
              const value = metrics.series[metric][modality]?.[index] ?? 0;
              if (value <= 0) return null;
              const height = (value / max) * plotHeight;
              base -= height;
              return (
                <rect
                  key={modality}
                  x={x}
                  y={base}
                  width={Math.max(1, barWidth * 0.68)}
                  height={Math.max(0, height)}
                  fill={MODALITY_META[modality].color}
                  rx={2}
                >
                  <title>{`${label} · ${MODALITY_META[modality].label}: ${formatMetricValue(value, metric)}`}</title>
                </rect>
              );
            })}
            {(labels.length <= 14 || index % 3 === 0) && (
              <text x={x + barWidth * 0.34} y={HEIGHT - 6} textAnchor="middle" fontSize={10} fill="var(--text-2)">
                {label}
              </text>
            )}
          </g>
        );
      })}

      {compare && labels.length > 1 && (
        <polyline
          fill="none"
          stroke="var(--text-1)"
          strokeWidth={1.6}
          strokeDasharray="4 3"
          opacity={0.7}
          points={previousTotals
            .map((value, index) => `${PAD_LEFT + index * barWidth + barWidth / 2},${y(value)}`)
            .join(' ')}
        />
      )}
    </svg>
  );
}
