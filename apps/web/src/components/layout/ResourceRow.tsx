export function ResourceRow({ label, pct, fill }: { label: string; pct: number; fill: string }) {
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-[30px] font-semibold text-[var(--text-2)]">{label}</span>
      <div className="h-1 flex-1 overflow-hidden rounded-[2px] bg-[var(--bg-4)]">
        <div
          className={`h-full rounded-[2px] transition-[width] duration-[600ms] ${fill}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="min-w-9 text-right font-semibold tabular-nums text-[var(--text-1)]">{pct}%</span>
    </div>
  );
}
