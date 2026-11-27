import type { WorkflowKpi } from '../workflowKpis';

const CARD = 'rounded-[14px] border border-t-[3px] border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3';
const LABEL = 'text-xs text-[var(--text-2)]';
const VALUE = 'block text-[22px] font-bold leading-tight';

/**
 * The five figures above the All-workflows list.
 *
 * The Runs card carries a seven-bar mini chart, so the "7 days" claim has a shape behind it
 * rather than one number with no denominator.
 */
export function WorkflowKpiRow({ kpis }: { kpis: WorkflowKpi[] }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {kpis.map((kpi) => {
        const max = kpi.trend ? Math.max(1, ...kpi.trend) : 1;
        return (
          <div key={kpi.id} className={CARD} style={{ borderTopColor: kpi.color }}>
            <span className={LABEL}>{kpi.label}</span>
            <b className={VALUE}>{kpi.value}</b>
            {kpi.trend && (
              <div
                className="mt-1 flex h-5 items-end gap-0.5"
                role="img"
                aria-label={`Runs per day: ${kpi.trend.join(', ')}`}
              >
                {kpi.trend.map((count, index) => (
                  <span
                    key={index}
                    className="min-h-[2px] flex-1 rounded-sm bg-[var(--blue)]/70"
                    style={{ height: `${Math.max(2, (count / max) * 100)}%` }}
                    title={`${count} run${count === 1 ? '' : 's'}`}
                  />
                ))}
              </div>
            )}
            <span className="mt-1 block text-[11px] text-[var(--text-3)]">{kpi.detail}</span>
          </div>
        );
      })}
    </div>
  );
}
