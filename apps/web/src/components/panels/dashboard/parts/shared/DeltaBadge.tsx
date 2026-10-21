import { cn } from '@/lib/utils';

/** ▲/▼ percentage change, or an em dash when there is no baseline. */
export function DeltaBadge({ delta }: { delta: number | null }) {
  if (delta === null || !Number.isFinite(delta)) {
    return <span className="text-xs text-[var(--text-3)]">—</span>;
  }
  const rounded = Math.abs(delta) < 0.05 ? 0 : delta;
  const up = rounded >= 0;
  return (
    <span
      className={cn(
        'text-xs font-bold tabular-nums',
        rounded === 0 ? 'text-[var(--text-2)]' : up ? 'text-[var(--green)]' : 'text-[var(--red)]',
      )}
      title={`${up ? 'Up' : 'Down'} ${Math.abs(rounded).toFixed(1)}% vs the previous period`}
    >
      {rounded === 0 ? '—' : `${up ? '▲' : '▼'} ${Math.abs(rounded).toFixed(1)}%`}
    </span>
  );
}
