import { Download, RefreshCw } from 'lucide-react';
import type { DashboardMetrics, DashboardSummary } from '@lofiaistudio/shared';
import { Switch } from '@/components/ui/switch';
import { buildDashboardCsv, runsInWindow, updatedAtLabel } from '../dashboardHelpers';
import { RANGE_OPTIONS } from '../dashboardCatalog';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useAuthStore } from '@/stores/authStore';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { exportDashboardCsv } from '@/lib/services/dashboardExport';
import { ProjectScopeSelect } from '../../shared/ProjectScopeSelect';

interface DashboardHeaderProps {
  summary?: DashboardSummary | undefined;
  metrics?: DashboardMetrics | undefined;
  updatedAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}

/**
 * Greeting, the period controls and the two actions.
 *
 * The subtitle is assembled from the real counts, and the "vs previous period"
 * switch is the same flag the deltas and the dashed chart line read.
 */
export function DashboardHeader({ summary, metrics, updatedAt, refreshing, onRefresh }: DashboardHeaderProps) {
  const range = useDashboardStore((state) => state.range);
  const setRange = useDashboardStore((state) => state.setRange);
  const compare = useDashboardStore((state) => state.compare);
  const setCompare = useDashboardStore((state) => state.setCompare);
  const metric = useDashboardStore((state) => state.metric);
  const user = useAuthStore((state) => state.user);
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const { data: runs = [] } = useWorkflowRuns();

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 5) return 'Working late';
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  })();
  // `user` is null when the Studio runs without accounts (the default local mode).
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? '';

  const currentRuns = metrics ? runsInWindow(runs, metrics.window.from, metrics.window.to) : [];
  const connected = summary?.runtimes.connected ?? 0;
  const models = summary?.runtimes.models ?? 0;

  return (
    <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">
          {greeting}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Your local studio has {connected} runtime{connected === 1 ? '' : 's'} online, {models} discovered models, and{' '}
          {currentRuns.length} workflow run{currentRuns.length === 1 ? '' : 's'} in this period.
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <ProjectScopeSelect id="dashboard-scope" />
        {updatedAt > 0 && <span className="text-xs text-[var(--text-3)]">Updated {updatedAtLabel(updatedAt)}</span>}
        <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
          <Switch checked={compare} onChange={setCompare} label="Compare with the previous period" />
          vs previous period
        </div>

        <div className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={range === option.value}
              className={`cursor-pointer rounded border-0 px-3 py-[5px] text-[12.5px] font-medium transition-colors ${
                range === option.value
                  ? 'bg-[var(--bg-4)] text-[var(--text-0)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text-0)]'
              }`}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw size={13} className={refreshing ? 'animate-spin' : undefined} />
          Refresh
        </button>

        <button
          type="button"
          disabled={!metrics}
          title={metrics ? 'Download the chart series as CSV' : 'Usage data is still loading'}
          onClick={() => {
            if (!metrics) return;
            exportDashboardCsv(buildDashboardCsv(metrics, metric), metric, range);
            pushToast('CSV exported');
          }}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 text-[12.5px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={13} />
          Export CSV
        </button>
      </div>
    </div>
  );
}
