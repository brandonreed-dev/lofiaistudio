import { KPI_TONE_COLOUR } from '../storageCatalog';
import type { StorageKpi } from '../types';

/**
 * The four measured figures.
 *
 * Each card is a figure plus its coverage caption — the same shape the Settings and
 * Servers KPI rows use, and the reason a reader can tell "0 files" from "not read
 * yet". No card is interactive: a figure that navigates somewhere is a second
 * navigation surface next to the tabs and the breadcrumbs.
 */
export function StorageKpiRow({ kpis }: { kpis: StorageKpi[] }) {
  return (
    <div className="mb-3.5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {kpis.map((kpi) => (
        <div
          key={kpi.id}
          className="min-w-0 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-3.5 py-3"
          style={{ borderTop: `3px solid ${KPI_TONE_COLOUR[kpi.tone]}` }}
        >
          <div className="text-[11.5px] font-medium text-[var(--text-2)]">{kpi.label}</div>
          <div
            className="mt-0.5 truncate text-[19px] font-bold tracking-[-0.02em] text-[var(--text-0)]"
            title={kpi.value}
          >
            {kpi.value}
          </div>
          <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-3)]">{kpi.caption}</div>
        </div>
      ))}
    </div>
  );
}
