import { useEffect } from 'react';
import { Radar, X } from 'lucide-react';
import type { RuntimeDiscoveryRow } from '@lofiaistudio/shared';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary } from './shared/buttons';
import { useDiscoverRuntimes } from '@/lib/queries/runtimes';

/**
 * Auto-discover.
 *
 * Probes the **known** local addresses (`POST /api/runtimes/discover`) rather than scanning
 * ports, and each row says three things: whether something answered, whether it is already
 * configured, and — when Studio knows one — the command that would start it.
 *
 * *Use this* writes the endpoint through the same `PUT /api/settings` the Configure tab uses.
 * It is offered only for a reachable row that is **not** already configured, so the button
 * never appears where it would change nothing. The command is *shown*, not applied: a
 * guessed launch command is exactly what the supervisor refuses to run.
 */
export function DiscoveryDialog({
  onClose,
  onUse,
  using,
}: {
  onClose: () => void;
  onUse: (row: RuntimeDiscoveryRow) => void;
  using: boolean;
}) {
  const discover = useDiscoverRuntimes();
  const scan = discover.mutate;

  // Scan as soon as the dialog opens: a "Scan" button the user must press first would be a
  // step with no purpose.
  useEffect(() => {
    scan();
  }, [scan]);

  const rows = discover.data ?? [];

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Auto-discover local servers"
    >
      <div className="flex max-h-[90vh] w-[min(680px,96vw)] flex-col overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)]">
        <div className="flex items-center gap-2 border-b border-[var(--border-c)] px-5 py-3.5">
          <Radar size={16} aria-hidden="true" />
          <b className="flex-1 text-[15px]">Auto-discover</b>
          <button type="button" aria-label="Close" className={btnSecondary} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto p-5">
          <p className="mb-3 text-[12.5px] text-[var(--text-2)]">
            Asking the addresses Studio knows how to talk to. This is not a port scan — only servers it can actually use
            are listed.
          </p>

          {discover.isPending ? (
            <p className="text-[13px] text-[var(--text-2)]">Probing…</p>
          ) : discover.isError ? (
            <p role="alert" className="text-[13px] text-[var(--red)]">
              The scan failed: {discover.error instanceof Error ? discover.error.message : 'unknown error'}
            </p>
          ) : (
            <div className="flex flex-col">
              {rows.map((row) => (
                <div
                  key={row.port}
                  className="flex items-center gap-3 border-b border-[var(--border-c)] py-2.5 last:border-0"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full',
                      row.reachable ? 'bg-[var(--green)]' : 'bg-[var(--text-3)]',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold">
                      {row.label} <span className="font-normal text-[var(--text-3)]">:{row.port}</span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-2)]">
                      {row.reachable
                        ? `Answered in ${row.latencyMs} ms${row.status === undefined ? '' : ` (HTTP ${row.status})`}`
                        : (row.error ?? 'No answer')}
                      {row.commandHint ? ` · typical command: ${row.commandHint}` : ''}
                    </div>
                  </div>
                  {row.configured ? (
                    <span className="shrink-0 text-[11.5px] text-[var(--green)]">already configured</span>
                  ) : row.reachable ? (
                    <button
                      type="button"
                      className={btnPrimary}
                      onClick={() => onUse(row)}
                      disabled={using}
                      title={`Point ${row.label} at ${row.url}`}
                    >
                      Use this
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-[var(--border-c)] px-5 py-3">
          <span className="text-[11.5px] text-[var(--text-3)]">
            Only one OpenAI-compatible server can be configured at a time.
          </span>
          <span className="flex-1" />
          <button type="button" className={btnSecondary} onClick={() => scan()} disabled={discover.isPending}>
            Rescan
          </button>
        </div>
      </div>
    </div>
  );
}
