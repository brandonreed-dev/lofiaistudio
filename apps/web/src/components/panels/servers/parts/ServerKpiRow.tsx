import { card } from './shared/buttons';
import type { ServerKpi } from '../types';

/** The card's accent, by tone. `--purple` does not exist; `--accent-2` is the violet. */
const TONE: Record<ServerKpi['tone'], string> = {
  accent: 'var(--accent)',
  green: 'var(--green)',
  blue: 'var(--blue)',
  amber: 'var(--amber)',
  red: 'var(--red)',
  purple: 'var(--accent-2)',
};

/**
 * The six measured figures.
 *
 * Each card carries its **coverage caption**, because a figure with no measurement is `—`
 * with a reason rather than a zero: "Models loaded 0 of 0" and "no service reported a model
 * list" are different claims, and only one of them is true here.
 *
 * The mock's six cards are otherwise kept — but "Memory in use / 32 GB" is the *host* figure
 * `GET /api/system/resources` measures, not a per-service attribution nothing reports.
 */
export function ServerKpiRow({ kpis }: { kpis: ServerKpi[] }) {
  return (
    <div className="mb-3 grid grid-cols-6 gap-3 max-[1200px]:grid-cols-3 max-[720px]:grid-cols-2">
      {kpis.map((kpi) => (
        <div
          key={kpi.id}
          className={`${card} min-w-0 px-3.5 py-3`}
          style={{ borderTop: `3px solid ${TONE[kpi.tone]}` }}
        >
          <div className="text-xs text-[var(--text-2)]">{kpi.label}</div>
          <div className="mt-0.5 text-[20px] font-bold tracking-[-0.02em]">{kpi.value}</div>
          {kpi.caption && <div className="mt-0.5 text-[11.5px] text-[var(--text-3)]">{kpi.caption}</div>}
        </div>
      ))}
    </div>
  );
}
