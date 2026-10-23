import { DeltaBadge, Sparkline } from '@/components/ui/metrics';
import { JOB_KPI_CARDS } from '../jobCatalog';
import type { JobKpi } from '../types';

/**
 * The six measured figures.
 *
 * Every value comes from `jobKpis`, which is where the honesty rules live: a rate with
 * nothing finished is `—`, an average carries a coverage caption, and a delta is `null`
 * when there is no baseline — the shared `DeltaBadge` renders that as `—` rather than `∞`.
 *
 * The row is rendered from `JOB_KPI_CARDS` rather than from the figures, so a card whose
 * figure is missing still appears (showing `—`) instead of silently vanishing.
 */
export function JobsKpiRow({ kpis }: { kpis: JobKpi[] }) {
  const byId = new Map(kpis.map((kpi) => [kpi.id, kpi]));

  return (
    <div className="mb-3.5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {JOB_KPI_CARDS.map((card) => {
        const kpi = byId.get(card.id);
        return (
          <div
            key={card.id}
            className="min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3 transition-colors"
            style={{ borderTop: `3px solid ${card.color}` }}
          >
            <div className="text-xs text-[var(--text-2)]">{card.label}</div>
            <div className="flex items-baseline gap-2">
              <span className="text-[22px] font-bold tracking-[-0.02em]">{kpi?.value ?? '—'}</span>
              {kpi && <DeltaBadge delta={kpi.delta} {...(kpi.inverse ? { inverse: true } : {})} />}
            </div>
            {kpi?.coverage && <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{kpi.coverage}</div>}
            {kpi?.series && <Sparkline values={kpi.series} color={card.color} />}
          </div>
        );
      })}
    </div>
  );
}
