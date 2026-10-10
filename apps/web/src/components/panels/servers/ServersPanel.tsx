import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { useConnectRuntimes, useRuntimes } from '@/lib/queries/runtimes';
import { RUNTIME_LABELS } from '@lofiaistudio/shared';
import { RefreshCw, Server } from 'lucide-react';
import type { RuntimeStatus } from '@lofiaistudio/shared';

export function ServersPanel() {
  const { data: runtimes = [], error } = useRuntimes();
  const { mutate: connectRuntimes } = useConnectRuntimes();
  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader title="Servers" subtitle="Runtime connections and status" />
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
            <Server size={20} /> Runtime Servers
          </div>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => connectRuntimes()}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="p-4">
          {error && <div className="mb-3 text-[13px] text-[var(--red)]">Error: {error.message}</div>}
          {runtimes.length === 0 ? (
            <EmptyState title="No runtime connections found." subtitle="Click Refresh to scan for runtimes." />
          ) : (
            <div className="grid grid-cols-4 gap-3.5 max-[1100px]:grid-cols-2 max-[700px]:grid-cols-1">
              {runtimes.map((rt: RuntimeStatus) => (
                <div
                  key={rt.type}
                  className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors hover:border-[var(--accent)] cursor-default p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] font-bold text-white">
                      <Server size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-semibold">{RUNTIME_LABELS[rt.type] ?? rt.type}</div>
                      <div className="break-all text-[11.5px] text-[var(--text-2)]">{rt.endpoint}</div>
                    </div>
                  </div>
                  <div className="flex gap-3 border-t border-[var(--border-c)] pt-2.5 text-[11.5px] text-[var(--text-2)] [&>span]:flex [&>span]:items-center [&>span]:gap-1">
                    <span
                      className={`inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold${rt.connected ? ' border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)]' : ' border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] text-[var(--red)]'}`}
                    >
                      {rt.connected ? 'Connected' : 'Offline'}
                    </span>
                    {rt.version && <span className="text-[11px] text-[var(--text-3)]">v{rt.version}</span>}
                  </div>
                  <div className="min-h-9 text-[12.5px] leading-[1.45] text-[var(--text-1)] mt-2">
                    {typeof rt.vramTotal === 'number' && (
                      <div className="text-xs text-[var(--text-2)]">
                        VRAM: {rt.vramUsage ?? 0} / {rt.vramTotal} MB
                      </div>
                    )}
                    <div className="text-xs text-[var(--text-2)]">
                      {Array.isArray(rt.models) ? `${rt.models.length} model(s)` : '0 models'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
