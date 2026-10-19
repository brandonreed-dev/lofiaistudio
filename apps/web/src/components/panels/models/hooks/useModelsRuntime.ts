import { useMemo } from 'react';
import { useConnectRuntimes, useRuntimes } from '@/lib/queries/runtimes';

export interface ModelsRuntimeState {
  /** How many runtimes answered — the honest panel-wide status. */
  connected: number;
  total: number;
  /** `3 of 7 runtimes connected`. */
  label: string;
  reconnecting: boolean;
  reconnect: () => void;
}

/**
 * The panel-wide runtime status for the header pill.
 *
 * Unlike the generator panels there is no single "the provider this run is about
 * to use" here — the Models panel lists every runtime at once — so the pill
 * reports how many of them are connected, from the same `/api/runtimes` cache the
 * Servers page and the Projects health popover read.
 *
 * `reconnect` calls `POST /api/runtimes/connect`, which re-probes the configured
 * runtimes; it does not launch a server process, which is why the button says
 * "Reconnect" and only appears while something is offline.
 */
export function useModelsRuntime(): ModelsRuntimeState {
  const { data: runtimes = [] } = useRuntimes();
  const connect = useConnectRuntimes();

  const connected = useMemo(() => runtimes.filter((status) => status.connected).length, [runtimes]);

  return {
    connected,
    total: runtimes.length,
    label: `${connected} of ${runtimes.length} runtimes connected`,
    reconnecting: connect.isPending,
    reconnect: () => connect.mutate(),
  };
}
