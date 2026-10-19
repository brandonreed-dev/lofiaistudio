import { formatBytes } from '@/components/ui/feedback';
import { runtimeLabel } from '../../modelPanelHelpers';
import type { ModelStats, RuntimeMemory } from '../../types';

const CARD = 'rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3';
const LABEL = 'text-xs text-[var(--text-2)]';
const VALUE = 'block text-[22px] font-bold leading-tight';

/**
 * The Installed tab's four stat cards.
 *
 * Every figure is counted from the real list. The mock's "Memory in use / 32 GB"
 * bar is replaced by the runtime's own VRAM figure where a runtime reports one —
 * nothing in this app exposes the machine's RAM, and no runtime attributes bytes
 * to an individual model, so a per-model segmented bar could only be invented.
 */
export function ModelStatsRow({ stats, memory }: { stats: ModelStats; memory: RuntimeMemory | null }) {
  const usedPercent = memory && memory.totalBytes > 0 ? Math.min(100, (memory.usedBytes / memory.totalBytes) * 100) : 0;

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className={CARD}>
        <span className={LABEL}>Installed models</span>
        <b className={VALUE}>{stats.total}</b>
      </div>

      <div className={CARD}>
        <span className={LABEL}>Loaded in memory</span>
        <b className={VALUE}>{stats.loaded}</b>
      </div>

      <div className={CARD}>
        <span className={LABEL}>On disk</span>
        <b className={VALUE}>{stats.onDiskBytes > 0 ? formatBytes(stats.onDiskBytes) : '—'}</b>
        <span className="text-[11px] text-[var(--text-3)]">
          {stats.sized === 0 ? 'No runtime reported a size' : `${stats.sized} of ${stats.total} reported a size`}
        </span>
      </div>

      <div className={CARD}>
        <span className={LABEL}>Memory in use</span>
        {memory ? (
          <>
            <b className="block text-[18px] font-bold leading-tight">
              {formatBytes(memory.usedBytes)} / {formatBytes(memory.totalBytes)}
            </b>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--bg-3)]">
              <div className="h-full bg-[var(--accent)] transition-[width]" style={{ width: `${usedPercent}%` }} />
            </div>
            <span className="text-[11px] text-[var(--text-3)]">{runtimeLabel(memory.runtime)} reports this</span>
          </>
        ) : (
          <>
            <b className="block text-[18px] font-bold leading-tight text-[var(--text-2)]">Not reported</b>
            <span className="text-[11px] text-[var(--text-3)]">
              No connected runtime advertises memory usage — ComfyUI does.
            </span>
          </>
        )}
      </div>
    </div>
  );
}
