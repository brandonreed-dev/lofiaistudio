import type { DashboardMetrics, Modality } from '@lofiaistudio/shared';
import { BarChart3 } from 'lucide-react';
import { ErrorState } from '@/components/ui/feedback';
import { useDashboardStore } from '@/stores/dashboardStore';
import { METRIC_OPTIONS, MODALITY_META } from '../dashboardCatalog';
import { tokenCoverageLabel } from '../dashboardHelpers';
import { DashboardCard } from './shared/DashboardCard';
import { UsageChart } from './UsageChart';
import { UsageDataTable } from './UsageDataTable';

/**
 * The chart card: metric switch, legend, chart, tokens caveat and data table.
 *
 * The empty state is driven by `usageSince` — an install that has never measured
 * a request says so rather than drawing a flat zero line that looks like a
 * broken runtime.
 */
export function UsageChartCard({
  metrics,
  loading,
  error,
  onRetry,
  className,
}: {
  metrics?: DashboardMetrics | undefined;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  className?: string;
}) {
  const metric = useDashboardStore((state) => state.metric);
  const setMetric = useDashboardStore((state) => state.setMetric);
  const compare = useDashboardStore((state) => state.compare);
  const hidden = useDashboardStore((state) => state.hiddenModalities);
  const toggleModality = useDashboardStore((state) => state.toggleModality);

  const metricLabel = METRIC_OPTIONS.find((option) => option.value === metric)?.label ?? 'Usage';
  const modalities: Modality[] = ['text', 'image', 'audio', 'video', '3d'];
  const active = metrics
    ? modalities.filter((modality) => (metrics.series[metric][modality] ?? []).some((value) => value > 0))
    : [];
  const visible = active.filter((modality) => !hidden.includes(modality));
  const tokensUnavailable = metric === 'tokens' && metrics?.tokenCoverage.textRequestsWithTokens === 0;

  return (
    <DashboardCard
      title={`${metricLabel} over time`}
      icon={<BarChart3 />}
      className={className}
      action={
        <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
          {METRIC_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={metric === option.value}
              onClick={() => setMetric(option.value)}
              className={`cursor-pointer rounded border-0 px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                metric === option.value
                  ? 'bg-[var(--bg-4)] text-[var(--text-0)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text-0)]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      }
    >
      {error ? (
        <ErrorState
          title="Usage metrics could not be loaded"
          message="The server did not answer /api/dashboard/metrics."
          onRetry={onRetry}
        />
      ) : loading || !metrics ? (
        <div className="h-[254px] animate-pulse rounded-md bg-[var(--bg-2)]" />
      ) : !metrics.usageSince ? (
        <div className="flex h-[254px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--border-c)] text-center">
          <div className="text-sm font-semibold text-[var(--text-1)]">No usage recorded yet</div>
          <div className="max-w-sm text-xs text-[var(--text-2)]">
            Requests are measured from this version onward. Generate something, run a workflow, or send a chat message
            and the chart will start filling in.
          </div>
        </div>
      ) : (
        <>
          <div className="mb-1.5 flex flex-wrap items-center gap-3">
            {active.map((modality) => {
              const off = hidden.includes(modality);
              return (
                <button
                  key={modality}
                  type="button"
                  aria-pressed={!off}
                  onClick={() => toggleModality(modality)}
                  className={`flex cursor-pointer items-center gap-1.5 rounded border-0 bg-transparent px-1 py-0.5 text-xs text-[var(--text-2)] transition-opacity ${
                    off ? 'opacity-35' : ''
                  }`}
                >
                  <span
                    className="block h-[9px] w-[9px] rounded-[3px]"
                    style={{ background: MODALITY_META[modality].color }}
                  />
                  {MODALITY_META[modality].label}
                </button>
              );
            })}
            {compare && <span className="ml-auto text-xs text-[var(--text-3)]">┄ previous period</span>}
          </div>

          <UsageChart metrics={metrics} metric={metric} visible={visible} compare={compare} />

          {tokensUnavailable && (
            <p className="mt-1 text-[11.5px] text-[var(--amber)]">
              None of the text runtimes reported token counts in this period. {tokenCoverageLabel(metrics)}.
            </p>
          )}

          <UsageDataTable metrics={metrics} metric={metric} hidden={hidden} />
        </>
      )}
    </DashboardCard>
  );
}
