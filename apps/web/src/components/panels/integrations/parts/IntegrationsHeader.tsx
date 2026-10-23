import { Plug, RefreshCw } from 'lucide-react';
import { IntegrationKpiRow } from './IntegrationKpiRow';
import type { IntegrationRow } from '../types';

/**
 * The panel's header: title, the two actions and the figures.
 *
 * **No theme button.** The shell's own toggle (`Layout`) owns theming, and a second
 * one here would be a second source of truth for it — the mock's 🌓 button is
 * deliberately not carried over.
 *
 * **"Ping all" is real, and says what it does:** it re-probes the runtimes
 * (`POST /api/runtimes/connect`) and validates every stored cloud key. It does not
 * claim to ping the mailboxes or the relays, which each have their own per-row
 * action, so the button is disabled when there is nothing of either kind.
 */
export function IntegrationsHeader({
  rows,
  pinging,
  onPingAll,
  onConnect,
}: {
  rows: IntegrationRow[];
  pinging: boolean;
  onPingAll: () => void;
  onConnect: () => void;
}) {
  const runtimeCount = rows.filter((row) => row.kind === 'runtime').length;
  const cloudKeyCount = rows.filter((row) => row.kind === 'cloud' && row.status === 'connected').length;
  const pingable = runtimeCount + cloudKeyCount;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Integrations &amp; Connections</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            External accounts, local runtime bridges, cloud API keys and messaging relays — read from the same sources
            their own panels use.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={pinging || pingable === 0}
            onClick={onPingAll}
            title={
              pingable === 0
                ? 'Nothing to ping yet — no runtimes registered and no cloud key stored.'
                : `Re-probes ${runtimeCount} runtime(s) and validates ${cloudKeyCount} stored key(s).`
            }
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-4)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={14} className={pinging ? 'animate-spin' : undefined} />
            {pinging ? 'Pinging…' : 'Ping all connections'}
          </button>
          <button
            type="button"
            onClick={onConnect}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          >
            <Plug size={14} /> Connect integration
          </button>
        </div>
      </div>

      <IntegrationKpiRow rows={rows} />
    </>
  );
}
