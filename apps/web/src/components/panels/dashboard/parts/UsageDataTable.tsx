import type { DashboardMetrics, Modality } from '@lofiaistudio/shared';
import { formatMetricValue, sumSeries } from '../dashboardHelpers';
import type { DashboardMetric } from '../types';

/** The chart's accessible equivalent: one row per bucket, with the visible total. */
export function UsageDataTable({
  metrics,
  metric,
  hidden,
}: {
  metrics: DashboardMetrics;
  metric: DashboardMetric;
  hidden: Modality[];
}) {
  const totals = sumSeries(metrics.series[metric], hidden);
  const metricLabel = metric === 'computeMs' ? 'Compute' : metric === 'tokens' ? 'Tokens' : metric;

  return (
    <details className="mt-2 text-xs text-[var(--text-2)]">
      <summary className="cursor-pointer select-none">Data table</summary>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr>
            <th scope="col" className="py-1 font-semibold">
              {metrics.window.bucket}
            </th>
            <th scope="col" className="py-1 text-right font-semibold">
              {metricLabel}
            </th>
          </tr>
        </thead>
        <tbody>
          {metrics.window.labels.map((label, index) => (
            <tr key={`${label}-row`} className="border-t border-[var(--border-c)]">
              <td className="py-1">{label}</td>
              <td className="py-1 text-right tabular-nums">{formatMetricValue(totals[index] ?? 0, metric)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
