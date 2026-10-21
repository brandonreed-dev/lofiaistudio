import { cn } from '@/lib/utils';

/**
 * The KPI sparkline and delta badge.
 *
 * These began in the Dashboard's `parts/shared/`, but the Activity panel needs
 * the same two figures. Importing another panel's internals would make one
 * panel depend on the other's file layout (the reason `lib/keyboard.ts` and
 * `textRuntimeParams.ts` were moved out), so they live here as UI primitives.
 */

/** A tiny SVG sparkline. Decorative — the KPI card's value carries the figure. */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100;
      const y = 28 - ((value - min) / span) * 24;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 100 30" width="100%" height="34" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polygon points={`0,30 ${points} 100,30`} fill={color} opacity="0.12" />
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** ▲/▼ percentage change, or an em dash when there is no baseline. */
export function DeltaBadge({ delta, inverse = false }: { delta: number | null; inverse?: boolean }) {
  if (delta === null || !Number.isFinite(delta)) {
    return <span className="text-xs text-[var(--text-3)]">—</span>;
  }
  const rounded = Math.abs(delta) < 0.05 ? 0 : delta;
  const up = rounded >= 0;
  const good = inverse ? !up : up;
  return (
    <span
      className={cn(
        'text-xs font-bold tabular-nums',
        rounded === 0 ? 'text-[var(--text-2)]' : good ? 'text-[var(--green)]' : 'text-[var(--red)]',
      )}
      title={`${up ? 'Up' : 'Down'} ${Math.abs(rounded).toFixed(1)}% vs the previous period`}
    >
      {rounded === 0 ? '—' : `${up ? '▲' : '▼'} ${Math.abs(rounded).toFixed(1)}%`}
    </span>
  );
}
