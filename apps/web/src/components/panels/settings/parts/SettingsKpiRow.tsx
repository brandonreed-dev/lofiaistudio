import type { SettingsKpi } from '../types';

/**
 * The four figures at the top of the panel.
 *
 * Every one is a measurement, and every one carries its coverage rule as a caption — a
 * figure that quietly covers three of seven runtimes is worse than no figure. The mock's
 * "Security vault level: 100%" is not here: the encryption is a fact about the
 * implementation, not something that can be measured, so it is a caption in About instead
 * (the `docs/integrations.md` "vault security score" precedent).
 */
export function SettingsKpiRow({ kpis }: { kpis: SettingsKpi[] }) {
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
          <div className="mt-0.5 truncate text-xs text-[var(--text-3)]" title={kpi.detail}>
            {kpi.detail}
          </div>
          {kpi.ratio !== null && (
            <div role="presentation" className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-3)]">
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.round(Math.min(1, Math.max(0, kpi.ratio)) * 100)}%`, background: kpi.color }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
