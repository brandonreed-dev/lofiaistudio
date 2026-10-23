import type { SystemResources } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { card } from './shared/buttons';
import type { ServerRow } from '../types';

/** A labelled figure with an optional progress bar. `—` when nothing was measured. */
function Meter({
  label,
  value,
  detail,
  percent,
  colour,
}: {
  label: string;
  value: string;
  detail?: string;
  percent?: number | undefined;
  colour: string;
}) {
  return (
    <div className={`${card} min-w-0 px-3.5 py-3`}>
      <div className="text-xs text-[var(--text-2)]">{label}</div>
      <div className="mt-0.5 text-[18px] font-bold tracking-[-0.02em]">{value}</div>
      {percent === undefined ? (
        <div className="mt-2 h-1.5 rounded-full bg-[var(--bg-3)]" aria-hidden="true" />
      ) : (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--bg-3)]" aria-hidden="true">
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: colour }}
          />
        </div>
      )}
      {detail && <div className="mt-1 text-[11.5px] text-[var(--text-3)]">{detail}</div>}
    </div>
  );
}

/**
 * The machine, as `GET /api/system/resources` measures it.
 *
 * Three real readings — CPU busy share over a 100 ms sample, host memory, and the data
 * drive — plus **runtime VRAM**, which only ComfyUI reports. There is no machine-wide GPU
 * figure anywhere in this build, so the mock's "GPU %" and "GPU memory / 12 GB" cards are
 * not drawn: a percentage of an unknown total would be invented.
 */
export function ServerHardwareRow({ resources, rows }: { resources?: SystemResources | undefined; rows: ServerRow[] }) {
  const vram = rows.filter((row) => row.vramTotal !== undefined && row.vramTotal > 0);
  const vramUsage = vram.reduce((total, row) => total + (row.vramUsage ?? 0), 0);
  const vramTotal = vram.reduce((total, row) => total + (row.vramTotal ?? 0), 0);

  return (
    <div className="mb-4 grid grid-cols-4 gap-3 max-[1000px]:grid-cols-2">
      <Meter
        label="CPU"
        value={resources?.cpu.usagePercent === undefined ? '—' : `${resources.cpu.usagePercent}%`}
        detail={
          resources?.cpu.usagePercent === undefined
            ? 'Not reported by this platform'
            : `${resources.cpu.cores} cores${resources.cpu.model ? ` · ${resources.cpu.model}` : ''}`
        }
        percent={resources?.cpu.usagePercent}
        colour="var(--accent)"
      />
      <Meter
        label="Memory"
        value={
          resources ? `${formatBytes(resources.memory.usedBytes)} / ${formatBytes(resources.memory.totalBytes)}` : '—'
        }
        detail={resources ? `${formatBytes(resources.memory.freeBytes)} free` : 'Not reported'}
        percent={resources ? (resources.memory.usedBytes / resources.memory.totalBytes) * 100 : undefined}
        colour="var(--blue)"
      />
      <Meter
        label="Data drive"
        value={
          resources?.disk ? `${formatBytes(resources.disk.usedBytes)} / ${formatBytes(resources.disk.totalBytes)}` : '—'
        }
        detail={resources?.disk ? resources.disk.path : 'statfs could not answer on this platform'}
        percent={resources?.disk ? (resources.disk.usedBytes / resources.disk.totalBytes) * 100 : undefined}
        colour="var(--amber)"
      />
      <Meter
        label="Runtime VRAM"
        value={vramTotal === 0 ? '—' : `${vramUsage} / ${vramTotal} MB`}
        detail={
          vramTotal === 0 ? 'No runtime reports its own VRAM' : `Reported by ${vram.map((row) => row.label).join(', ')}`
        }
        percent={vramTotal === 0 ? undefined : (vramUsage / vramTotal) * 100}
        colour="var(--pink)"
      />
    </div>
  );
}
