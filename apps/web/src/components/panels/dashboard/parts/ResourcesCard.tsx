import { HardDrive } from 'lucide-react';
import type { DashboardSummary, Modality } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useStorageSources } from '@/lib/queries/storage';
import { MODALITY_META } from '../dashboardCatalog';
import { DashboardCard } from './shared/DashboardCard';

function Meter({ label, value, pct, color }: { label: string; value: string; pct: number; color: string }) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between gap-2 text-[12.5px]">
        <span className="text-[var(--text-1)]">{label}</span>
        <strong className="tabular-nums">{value}</strong>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-3)]">
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }}
        />
      </div>
    </div>
  );
}

/**
 * Resources the app can actually read: a runtime's own VRAM, the loaded-model
 * count, and the storage sources that exist. There is no machine-wide RAM/CPU
 * figure anywhere in the server, so this card does not draw one.
 */
export function ResourcesCard({ summary, className }: { summary?: DashboardSummary | undefined; className?: string }) {
  const { data: runtimes = [] } = useRuntimes();
  const { data: sources = [] } = useStorageSources();
  const withVram = runtimes.find((runtime) => runtime.vramTotal !== undefined && runtime.vramUsage !== undefined);
  const existingSources = sources.filter((source) => source.exists).length;
  const modalities = (Object.keys(MODALITY_META) as Modality[]).filter(
    (modality) => (summary?.runtimes.byModality[modality] ?? 0) > 0,
  );

  return (
    <DashboardCard title="Resources & storage" icon={<HardDrive />} className={className}>
      {withVram && withVram.vramTotal ? (
        <Meter
          label="Runtime memory (VRAM)"
          value={`${formatBytes(withVram.vramUsage ?? 0)} / ${formatBytes(withVram.vramTotal)}`}
          pct={((withVram.vramUsage ?? 0) / withVram.vramTotal) * 100}
          color="var(--pink)"
        />
      ) : (
        <div className="mb-3">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="text-[var(--text-1)]">Runtime memory (VRAM)</span>
            <strong>Not reported</strong>
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-3)]">No connected runtime advertises its VRAM usage.</p>
        </div>
      )}

      <Meter
        label="Models loaded"
        value={`${summary?.runtimes.loaded ?? 0} / ${summary?.runtimes.models ?? 0}`}
        pct={summary && summary.runtimes.models > 0 ? (summary.runtimes.loaded / summary.runtimes.models) * 100 : 0}
        color="var(--accent)"
      />

      <Meter
        label="Storage sources available"
        value={`${existingSources} / ${sources.length || 0}`}
        pct={sources.length > 0 ? (existingSources / sources.length) * 100 : 0}
        color="var(--green)"
      />

      {modalities.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-c)] pt-2">
          {modalities.map((modality) => (
            <span
              key={modality}
              className="rounded-full border border-[var(--border-c)] bg-[var(--bg-2)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
            >
              {MODALITY_META[modality].label} · {summary?.runtimes.byModality[modality] ?? 0}
            </span>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
