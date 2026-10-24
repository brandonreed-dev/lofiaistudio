import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, CircleOff, Gauge, Hash, Package, Timer } from 'lucide-react';
import type { SkillKpi } from '../types';
import { SKILL_KPI_TONES } from '../skillCatalog';
import { DeltaBadge } from '@/components/ui/metrics';

const ICONS: Record<SkillKpi['key'], LucideIcon> = {
  installed: Package,
  runs: Hash,
  quality: Gauge,
  latency: Timer,
  unavailable: AlertTriangle,
  'never-run': CircleOff,
};

/**
 * The six figures above the list.
 *
 * Every one is measured: the mock's cards re-based onto recorded runs, each with a caption saying
 * what it covers. A card whose figure has no measurement shows `—` rather than a zero, and only
 * the two that can carry a delta do.
 */
export function SkillKpiRow({ kpis }: { kpis: SkillKpi[] }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3.5 lg:grid-cols-3 xl:grid-cols-6">
      {kpis.map((kpi) => {
        const Icon = ICONS[kpi.key];
        const color = SKILL_KPI_TONES[kpi.tone];
        return (
          <div
            key={kpi.key}
            className="relative overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 after:absolute after:left-0 after:right-0 after:top-0 after:h-0.5 after:bg-[var(--tone)] after:opacity-70 after:content-['']"
            style={{ '--tone': color } as React.CSSProperties}
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4"
              style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
            >
              <Icon />
            </span>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[25px] font-bold tracking-[-0.02em] tabular-nums">{kpi.value}</span>
              <DeltaBadge delta={kpi.delta} />
            </div>
            <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{kpi.label}</div>
            <div className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-3)]">{kpi.detail}</div>
          </div>
        );
      })}
    </div>
  );
}
