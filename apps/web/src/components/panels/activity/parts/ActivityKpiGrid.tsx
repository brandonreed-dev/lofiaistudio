import { DeltaBadge, Sparkline } from '@/components/ui/metrics';
import type { ActivityKpi } from '../types';

/** Six figures, each with its coverage caption and a previous-window delta. */
export function ActivityKpiGrid({ kpis }: { kpis: ActivityKpi[] }) {
  return (
    <div className="mb-4 grid grid-cols-6 gap-3 max-[1250px]:grid-cols-3 max-[700px]:grid-cols-1">
      {kpis.map((kpi) => (
        <section
          key={kpi.id}
          className="min-w-0 rounded-[10px] border border-t-[3px] border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3"
          style={{ borderTopColor: kpi.color }}
        >
          <div className="text-xs text-[var(--text-2)]">{kpi.label}</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span className="text-[24px] font-bold tracking-[-0.02em] tabular-nums">{kpi.value}</span>
            {kpi.sub && <span className="text-xs text-[var(--text-2)]">{kpi.sub}</span>}
            <DeltaBadge delta={kpi.delta} {...(kpi.inverse ? { inverse: true } : {})} />
          </div>
          {kpi.series && <Sparkline values={kpi.series} color={kpi.color} />}
          {kpi.detail && <div className="mt-1 text-[11px] leading-snug text-[var(--text-3)]">{kpi.detail}</div>}
        </section>
      ))}
    </div>
  );
}
