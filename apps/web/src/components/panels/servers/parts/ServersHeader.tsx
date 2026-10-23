import { Radar, RefreshCw } from 'lucide-react';
import { btnPrimary, btnSecondary } from './shared/buttons';

/**
 * The panel header.
 *
 * Two actions, and the vocabulary is deliberate:
 *
 * - **Reconnect runtimes** is `POST /api/runtimes/connect` — it re-probes the configured
 *   runtimes and launches nothing, so "Start all" would be a claim the endpoint cannot keep.
 * - **Auto-discover** probes the known local addresses (`POST /api/runtimes/discover`) and
 *   offers to point a service at one that answered.
 *
 * No theme button: the shell's own toggle (`Layout`) owns theming.
 */
export function ServersHeader({
  onDiscover,
  onReconnect,
  reconnecting,
}: {
  onDiscover: () => void;
  onReconnect: () => void;
  reconnecting: boolean;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.015em]">Servers</h1>
        <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
          Runtime connections, health and process control — read from the runtimes themselves.
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={onDiscover}>
          <Radar size={14} /> Auto-discover
        </button>
        <button
          type="button"
          className={btnPrimary}
          onClick={onReconnect}
          disabled={reconnecting}
          title="Re-probes the configured runtimes. It does not launch a server process."
        >
          <RefreshCw size={14} className={reconnecting ? 'animate-spin' : undefined} />
          {reconnecting ? 'Checking…' : 'Reconnect runtimes'}
        </button>
      </div>
    </div>
  );
}
