import type { LucideIcon } from 'lucide-react';
import { Activity, Bot, DollarSign, Gauge, Hash, Image as ImageIcon, Timer, Users, Workflow } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardMetrics, DashboardSummary } from '@lofiaistudio/shared';
import { ErrorState } from '@/components/ui/feedback';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { useDashboardStore } from '@/stores/dashboardStore';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { pathForView } from '@/routes/routePaths';
import { buildKpis } from '../dashboardHelpers';
import { TONE_COLOR } from '../dashboardCatalog';
import type { KpiKey, KpiModel } from '../types';
import { DeltaBadge } from '@/components/ui/metrics';
import { Sparkline } from '@/components/ui/metrics';

const ICONS: Record<KpiKey, LucideIcon> = {
  requests: Activity,
  tokens: Hash,
  throughput: Gauge,
  compute: Timer,
  runs: Workflow,
  assets: ImageIcon,
  spend: DollarSign,
  agents: Users,
  agentTasks: Bot,
};

/**
 * The eight KPI cards.
 *
 * Series-backed cards switch the chart metric; count cards navigate. Both are
 * the mock's drill-down, without a "detail view" that does not exist.
 */
export function KpiGrid({
  summary,
  metrics,
  compare,
  loading,
  error,
  onRetry,
}: {
  summary?: DashboardSummary | undefined;
  metrics?: DashboardMetrics | undefined;
  compare: boolean;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const navigate = useNavigate();
  const setMetric = useDashboardStore((state) => state.setMetric);
  const { data: runs = [] } = useWorkflowRuns();

  if (error) {
    return (
      <div className="mb-[18px]">
        <ErrorState
          title="The dashboard summary could not be loaded"
          message="The server did not answer /api/dashboard/summary."
          onRetry={onRetry}
        />
      </div>
    );
  }

  if (loading || !summary || !metrics) {
    return (
      <div className="mb-[18px] grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <div
            key={index}
            className="h-[132px] animate-pulse rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
          />
        ))}
      </div>
    );
  }

  const kpis = buildKpis({ summary, metrics, runs });

  const open = (kpi: KpiModel) => {
    if (kpi.metric) {
      setMetric(kpi.metric);
      return;
    }
    if (kpi.key === 'runs') {
      useWorkflowsStore.getState().setTab('runs');
      navigate(pathForView('workflows'));
      return;
    }
    if (kpi.view) navigate(pathForView(kpi.view));
  };

  return (
    <div className="mb-[18px] grid grid-cols-2 gap-3.5 lg:grid-cols-4">
      {kpis.map((kpi) => {
        const Icon = ICONS[kpi.key];
        const color = TONE_COLOR[kpi.tone];
        return (
          <button
            key={kpi.key}
            type="button"
            onClick={() => open(kpi)}
            title={
              kpi.metric ? `Show ${kpi.label.toLowerCase()} in the chart` : kpi.view ? `Open ${kpi.view}` : undefined
            }
            className="relative cursor-pointer overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 text-left transition-[border-color,transform] after:absolute after:left-0 after:right-0 after:top-0 after:h-0.5 after:bg-[var(--tone)] after:opacity-70 after:content-[''] hover:-translate-y-px hover:border-[var(--border-strong)]"
            style={{ '--tone': color } as React.CSSProperties}
          >
            <div className="flex items-center justify-between">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4"
                style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
              >
                <Icon />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[25px] font-bold tracking-[-0.02em] tabular-nums">{kpi.value}</span>
              <DeltaBadge delta={compare ? kpi.delta : null} />
            </div>
            <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{kpi.label}</div>
            {kpi.detail && (
              <div className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-3)]">{kpi.detail}</div>
            )}
            {kpi.series && <Sparkline values={kpi.series} color={color} />}
          </button>
        );
      })}
    </div>
  );
}
