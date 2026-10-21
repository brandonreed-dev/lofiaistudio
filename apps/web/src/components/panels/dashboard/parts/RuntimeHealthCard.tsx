import { Cpu } from 'lucide-react';
import type { DashboardSummary } from '@lofiaistudio/shared';
import { RUNTIME_LABELS } from '@lofiaistudio/shared';
import { formatBytes } from '@/components/ui/feedback';
import { useRuntimes } from '@/lib/queries/runtimes';
import { DashboardCard } from './shared/DashboardCard';
import { StatusPill } from './shared/StatusPill';

/**
 * Current runtime status.
 *
 * There is no uptime history collection, so this card shows what `/api/runtimes`
 * actually knows — connected, endpoint, models, VRAM when the runtime reports it
 * — and says so rather than drawing thirty days of fabricated bars.
 */
export function RuntimeHealthCard({
  summary,
  className,
}: {
  summary?: DashboardSummary | undefined;
  className?: string;
}) {
  const { data: runtimes = [], isLoading } = useRuntimes();
  const connected = summary?.runtimes.connected ?? runtimes.filter((runtime) => runtime.connected).length;
  const total = summary?.runtimes.total ?? runtimes.length;

  return (
    <DashboardCard
      title="Runtime health"
      icon={<Cpu />}
      className={className}
      action={
        <StatusPill tone={connected === total && total > 0 ? 'ok' : 'warn'}>
          {connected}/{total || 0} online
        </StatusPill>
      }
    >
      {isLoading && runtimes.length === 0 ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-9 animate-pulse rounded bg-[var(--bg-2)]" />
          ))}
        </div>
      ) : runtimes.length === 0 ? (
        <div className="py-4 text-center text-xs text-[var(--text-2)]">No runtimes are registered.</div>
      ) : (
        <div className="flex flex-col">
          {runtimes.map((runtime) => (
            <div
              key={runtime.type}
              className="flex items-center gap-2 border-t border-[var(--border-c)] py-2 first:border-t-0 first:pt-0"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: runtime.connected ? 'var(--green)' : 'var(--red)' }}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold">{RUNTIME_LABELS[runtime.type] ?? runtime.type}</div>
                <div className="truncate text-[11px] text-[var(--text-3)]">{runtime.endpoint}</div>
              </div>
              <div className="shrink-0 text-right text-[11.5px] text-[var(--text-2)]">
                <div>{runtime.models.length} models</div>
                {runtime.vramTotal !== undefined && runtime.vramUsage !== undefined && (
                  <div className="text-[11px] text-[var(--text-3)]">
                    {formatBytes(runtime.vramUsage)} / {formatBytes(runtime.vramTotal)}
                  </div>
                )}
              </div>
              <StatusPill tone={runtime.connected ? 'ok' : 'err'}>{runtime.connected ? 'UP' : 'DOWN'}</StatusPill>
            </div>
          ))}
          <p className="mt-2 border-t border-[var(--border-c)] pt-2 text-[11px] text-[var(--text-3)]">
            Current status from /api/runtimes; uptime history is not recorded.
          </p>
        </div>
      )}
    </DashboardCard>
  );
}
