import { HardDrive } from 'lucide-react';
import type { DashboardSummary, Modality } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { useRuntimes } from '@/lib/queries/runtimes';
import { useStorageSources } from '@/lib/queries/storage';
import { useSystemResources } from '@/lib/queries/system';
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
 * Resources the app can actually read: the host's RAM/CPU/disk, a runtime's own
 * VRAM, the loaded-model count, and the configured storage sources.
 *
 * Machine readings come from `/api/system/resources` (the browser cannot ask the
 * host); VRAM remains the runtime's own report, and is shown as "not reported"
 * when no runtime advertises it rather than as zero.
 */
export function ResourcesCard({ summary, className }: { summary?: DashboardSummary | undefined; className?: string }) {
  const { data: runtimes = [] } = useRuntimes();
  const { data: sources = [] } = useStorageSources();
  const { data: resources } = useSystemResources({ live: true });
  const withVram = runtimes.find((runtime) => runtime.vramTotal !== undefined && runtime.vramUsage !== undefined);
  const existingSources = sources.filter((source) => source.exists).length;
  const modalities = (Object.keys(MODALITY_META) as Modality[]).filter(
    (modality) => (summary?.runtimes.byModality[modality] ?? 0) > 0,
  );

  return (
    <DashboardCard title="Resources & storage" icon={<HardDrive />} className={className}>
      {resources && (
        <Meter
          label="Machine memory (RAM)"
          value={`${formatBytes(resources.memory.usedBytes)} / ${formatBytes(resources.memory.totalBytes)}`}
          pct={resources.memory.totalBytes > 0 ? (resources.memory.usedBytes / resources.memory.totalBytes) * 100 : 0}
          color="var(--blue)"
        />
      )}

      {resources?.cpu.usagePercent !== undefined && (
        <Meter
          label={`CPU (${resources.cpu.cores} core${resources.cpu.cores === 1 ? '' : 's'})`}
          value={`${resources.cpu.usagePercent.toFixed(1)}%`}
          pct={resources.cpu.usagePercent}
          color="var(--accent-2)"
        />
      )}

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

      {resources?.disk ? (
        <>
          <Meter
            label="Data drive"
            value={`${formatBytes(resources.disk.freeBytes)} free`}
            pct={resources.disk.totalBytes > 0 ? (resources.disk.usedBytes / resources.disk.totalBytes) * 100 : 0}
            color="var(--green)"
          />
          <p className="-mt-2 mb-3 truncate text-[11px] text-[var(--text-3)]" title={resources.disk.path}>
            {resources.disk.path}
          </p>
        </>
      ) : null}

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
