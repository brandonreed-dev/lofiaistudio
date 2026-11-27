import type { SystemResources } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import type { ModelStats } from '../../types';

const CARD = 'rounded-[14px] border border-t-[3px] border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3';
const LABEL = 'text-xs text-[var(--text-2)]';
const VALUE = 'block text-[22px] font-bold leading-tight';

/**
 * The Installed tab's five stat cards.
 *
 * "Memory in use" used to read a runtime's own VRAM report, which only ComfyUI provides — so it
 * said "Not reported" on most machines. The two memory cards now read the **host** figures from
 * `GET /api/system/resources` (the same source the Dashboard and Servers use), and a platform
 * with no GPU reading shows `—` rather than a made-up zero.
 */
export function ModelStatsRow({ stats, resources }: { stats: ModelStats; resources?: SystemResources | undefined }) {
  const memory = resources?.memory;
  const gpu = resources?.gpu;
  const memoryPercent =
    memory && memory.totalBytes > 0 ? Math.min(100, (memory.usedBytes / memory.totalBytes) * 100) : 0;

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div className={CARD} style={{ borderTopColor: 'var(--accent)' }}>
        <span className={LABEL}>Installed models</span>
        <b className={VALUE}>{stats.total}</b>
      </div>

      <div className={CARD} style={{ borderTopColor: 'var(--blue)' }}>
        <span className={LABEL}>Loaded in memory</span>
        <b className={VALUE}>{stats.loaded}</b>
      </div>

      <div className={CARD} style={{ borderTopColor: 'var(--amber)' }}>
        <span className={LABEL}>On disk</span>
        <b className={VALUE}>{stats.onDiskBytes > 0 ? formatBytes(stats.onDiskBytes) : '—'}</b>
        <span className="text-[11px] text-[var(--text-3)]">
          {stats.sized === 0 ? 'No runtime reported a size' : `${stats.sized} of ${stats.total} reported a size`}
        </span>
      </div>

      <div className={CARD} style={{ borderTopColor: 'var(--green)' }}>
        <span className={LABEL}>System memory</span>
        <b className="block text-[18px] font-bold leading-tight">
          {memory ? `${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)}` : '—'}
        </b>
        {memory ? (
          <>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--bg-3)]">
              <div className="h-full bg-[var(--green)] transition-[width]" style={{ width: `${memoryPercent}%` }} />
            </div>
            <span className="text-[11px] text-[var(--text-3)]">{formatBytes(memory.freeBytes)} free</span>
          </>
        ) : (
          <span className="text-[11px] text-[var(--text-3)]">Not reported by this platform</span>
        )}
      </div>

      <div className={CARD} style={{ borderTopColor: 'var(--pink)' }}>
        <span className={LABEL}>System VRAM</span>
        <b className="block text-[18px] font-bold leading-tight">
          {gpu?.totalBytes ? `${formatBytes(gpu.usedBytes ?? 0)} / ${formatBytes(gpu.totalBytes)}` : '—'}
        </b>
        <span className="text-[11px] text-[var(--text-3)]">
          {gpu?.totalBytes ? `${gpu.name ?? 'GPU'} · ${gpu.source}` : 'No GPU reading on this platform'}
        </span>
      </div>
    </div>
  );
}
