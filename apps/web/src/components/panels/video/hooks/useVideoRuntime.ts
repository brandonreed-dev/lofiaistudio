import { useMemo } from 'react';
import { RUNTIME_LABELS, type RuntimeType } from '@lofiaistudio/shared';
import { useConnectRuntimes, useRuntimes } from '@/lib/queries/runtimes';
import { usePanelProvider } from '../../shared/ProviderSelect';

export interface VideoRuntimeState {
  /** Display label for the selected video provider. */
  label: string;
  connected: boolean;
  /** True while the reconnect mutation is in flight. */
  reconnecting: boolean;
  reconnect: () => void;
}

/**
 * The video runtime the panel is about to generate with, read from the shared
 * runtime cache (`/api/runtimes`) — the same source the Servers page and the
 * Projects health popover read, so the panel cannot disagree with them.
 *
 * `reconnect` calls `POST /api/runtimes/connect`, which is
 * `adapterRegistry.connectAll()`: it re-probes the configured runtimes. It does
 * **not** launch a server process, which is why the button that calls it says
 * "Reconnect", not "Start".
 */
export function useVideoRuntime(): VideoRuntimeState {
  const { effectiveProvider } = usePanelProvider('video');
  const { data: runtimes = [] } = useRuntimes();
  const connect = useConnectRuntimes();

  const runtime = useMemo(
    () => runtimes.find((status) => status.type === effectiveProvider),
    [runtimes, effectiveProvider],
  );

  return {
    label: effectiveProvider ? (RUNTIME_LABELS[effectiveProvider as RuntimeType] ?? effectiveProvider) : 'No runtime',
    connected: Boolean(runtime?.connected),
    reconnecting: connect.isPending,
    reconnect: () => connect.mutate(),
  };
}
