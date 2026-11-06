import { useDashboardMetrics, useDashboardSummary } from '@/lib/queries/orchestration';
import { useDashboardStore } from '@/stores/dashboardStore';
import { DashboardHeader } from './parts/DashboardHeader';
import { KpiGrid } from './parts/KpiGrid';
import { UsageChartCard } from './parts/UsageChartCard';
import { InsightsCard } from './parts/InsightsCard';
import { ModelLeaderboardCard } from './parts/ModelLeaderboardCard';
import { RuntimeHealthCard } from './parts/RuntimeHealthCard';
import { UsageHeatmapCard } from './parts/UsageHeatmapCard';
import { WorkflowReliabilityCard } from './parts/WorkflowReliabilityCard';
import { ResourcesCard } from './parts/ResourcesCard';
import { AgentsCard } from './parts/AgentsCard';
import { TodayCard } from './parts/TodayCard';
import { LiveActivityCard } from './parts/LiveActivityCard';
import { RecentRunsCard } from './parts/RecentRunsCard';
import { ModelUsageDrawer } from './parts/ModelUsageDrawer';
import { useDashboardHotkeys } from './hooks/useDashboardHotkeys';
import { useDashboardRefresh } from './hooks/useDashboardRefresh';
import { ScopeCoverage } from '../shared/ScopeCoverage';
import { useProjectScope } from '../shared/useProjectScope';

/**
 * The Dashboard.
 *
 * A thin orchestrator: it owns the two shared server payloads (summary and
 * range metrics), the refresh action and the drawer's open state. Every card
 * derives what it renders from those props or from its own domain query, and
 * every number is measured — see `dashboardHelpers.ts` for the rules.
 */
export function DashboardPanel() {
  const range = useDashboardStore((state) => state.range);
  const compare = useDashboardStore((state) => state.compare);
  const selectedModelKey = useDashboardStore((state) => state.selectedModelKey);
  const selectModel = useDashboardStore((state) => state.selectModel);

  /**
   * The Studio-wide scope, sent to the **server**.
   *
   * Every figure on this page is an aggregate the server computed, so the scope has to travel with the
   * request — filtering a total in the browser is not the same as totalling a subset. The row-based
   * counts in `summary` are scoped too; the runtimes are not, because a process belongs to the machine
   * rather than to a project, and the caption below says so.
   */
  const { effectiveScopeId, label: scopeLabel } = useProjectScope();
  const project = effectiveScopeId || undefined;

  const summaryQuery = useDashboardSummary({ live: true, ...(project ? { project } : {}) });
  const metricsQuery = useDashboardMetrics(range, project);
  const { refresh, refreshing } = useDashboardRefresh();

  useDashboardHotkeys({
    onRefresh: refresh,
    onEscape: () => selectModel(null),
  });

  const summary = summaryQuery.data;
  const metrics = metricsQuery.data;
  const loading = summaryQuery.isLoading || metricsQuery.isLoading;
  const error = summaryQuery.isError || metricsQuery.isError;
  const updatedAt = Math.max(summaryQuery.dataUpdatedAt, metricsQuery.dataUpdatedAt);

  return (
    <div className="mx-auto px-7 pb-12 pt-6">
      {/*
        The local-first banner is deliberately not mounted. The UX pass replaced it
        with the Resources / Today / Live activity row below, which answers the same
        "what is running" question without repeating the execution-mode claim; the
        component is kept in `parts/DashboardBanner.tsx` for the layout it draws, and
        the KPI row it used to introduce is pinned by `dashboardHelpers.test.ts`.
      */}
      <DashboardHeader
        summary={summary}
        metrics={metrics}
        updatedAt={updatedAt}
        refreshing={refreshing || summaryQuery.isFetching || metricsQuery.isFetching}
        onRefresh={refresh}
      />

      <div className="mb-[18px] grid gap-3.5 xl:grid-cols-12">
        <ResourcesCard className="xl:col-span-4" summary={summary} />
        <TodayCard className="xl:col-span-4" summary={summary} />
        <LiveActivityCard className="xl:col-span-4" summary={summary} />
      </div>

      {project && metrics?.scope && (
        <ScopeCoverage
          scopeLabel={scopeLabel}
          inScope={metrics.scope.inScope}
          unattributed={metrics.scope.unattributed}
          total={metrics.scope.total}
        />
      )}

      <KpiGrid
        summary={summary}
        metrics={metrics}
        compare={compare}
        loading={loading}
        error={error}
        onRetry={() => {
          void summaryQuery.refetch();
          void metricsQuery.refetch();
        }}
      />

      <div className="grid gap-3.5 xl:grid-cols-12">
        <UsageChartCard
          className="xl:col-span-8"
          metrics={metrics}
          loading={metricsQuery.isLoading}
          error={metricsQuery.isError}
          onRetry={() => void metricsQuery.refetch()}
        />

        <InsightsCard className="xl:col-span-4" summary={summary} metrics={metrics} />

        <ModelLeaderboardCard className="xl:col-span-7" metrics={metrics} />
        <RuntimeHealthCard className="xl:col-span-5" summary={summary} />

        <UsageHeatmapCard className="xl:col-span-4" metrics={metrics} />
        <WorkflowReliabilityCard className="xl:col-span-4" metrics={metrics} />
        <AgentsCard className="xl:col-span-4" summary={summary} />

        <RecentRunsCard className="xl:col-span-12" />
      </div>

      {selectedModelKey && <ModelUsageDrawer metrics={metrics} />}
    </div>
  );
}
