import type { LicenseKpi } from '../types';

/**
 * The four figures at the top of the panel.
 *
 * Every one is a fact the build can prove, and every one carries what it is made of as the
 * caption — the `SettingsKpiRow` rule. There is **no progress bar**: none of these has a
 * denominator, and a bar drawn against nothing is the "figure with no measurement" failure the
 * Models and Jobs panels document.
 */
export function LicenseKpiRow({ kpis }: { kpis: LicenseKpi[] }) {
  return (
    <div className="mb-5 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      {kpis.map((kpi) => (
        <div
          key={kpi.id}
          data-kpi={kpi.id}
          className="min-w-0 rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3.5 transition-colors"
          style={{ borderTop: `3px solid ${kpi.color}` }}
        >
          <div className="text-xs font-medium text-[var(--text-2)]">{kpi.label}</div>
          <div className="mt-0.5 text-[22px] font-bold tracking-[-0.02em]">{kpi.value}</div>
          <div className="mt-0.5 text-xs leading-[1.5] text-[var(--text-3)]">{kpi.detail}</div>
        </div>
      ))}
    </div>
  );
}
