import { useCallback, useState } from 'react';
import type { RuntimeProbeResult, RuntimeServiceId } from '@lofiaistudio/shared';
import { RUNTIME_SERVICES } from '@lofiaistudio/shared';
import { useConnectRuntimes, useProbeRuntime, useRuntimeProcessAction } from '@/lib/queries/runtimes';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { useAppDialog } from '@/components/ui/dialog';

/** The outcome of the last *Test* on a service, so its row can show it. */
export interface ServerTestResult {
  ok: boolean;
  message: string;
  latencyMs?: number;
}

/**
 * The panel's one action surface.
 *
 * The card, its menu, the conflict banner and the lightbox all call this, so the endpoint,
 * the toast and the failure message for "start this service" exist once. The *form* writes
 * live in `useServerDraft` — this hook deliberately knows nothing about drafts.
 *
 * Every action here is one the server can actually perform:
 *
 * | action | endpoint |
 * | --- | --- |
 * | start / stop / restart | `POST /api/runtimes/:service/{start,stop,restart}` (503 while supervision is off) |
 * | test | `POST /api/runtimes/probe` — server-side, so CORS cannot hide an answer |
 * | reconnect | `POST /api/runtimes/connect` — re-probes; it does not launch anything |
 */
export function useServerActions() {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const dialog = useAppDialog();
  const start = useRuntimeProcessAction('start');
  const stop = useRuntimeProcessAction('stop');
  const restart = useRuntimeProcessAction('restart');
  const probe = useProbeRuntime();
  const connect = useConnectRuntimes();

  const [busyService, setBusyService] = useState<RuntimeServiceId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<RuntimeServiceId, ServerTestResult>>>({});

  const labelFor = (service: RuntimeServiceId): string => RUNTIME_SERVICES[service].label;

  const run = useCallback(
    async (service: RuntimeServiceId, verb: string, work: () => Promise<unknown>) => {
      setBusyService(service);
      const started = Date.now();
      try {
        await work();
        // The measured round trip of the action just run — never a stored latency.
        pushToast(`${labelFor(service)} ${verb} (${Date.now() - started} ms)`);
      } catch (error) {
        const message = error instanceof Error ? error.message : `${verb} failed`;
        pushToast(`${labelFor(service)}: ${message}`);
      } finally {
        setBusyService(null);
      }
    },
    [pushToast],
  );

  const startService = useCallback(
    (service: RuntimeServiceId) => run(service, 'starting…', () => start.mutateAsync(service)),
    [run, start],
  );
  const stopService = useCallback(
    (service: RuntimeServiceId) => run(service, 'stopping…', () => stop.mutateAsync(service)),
    [run, stop],
  );
  const restartService = useCallback(
    (service: RuntimeServiceId) => run(service, 'restarting…', () => restart.mutateAsync(service)),
    [run, restart],
  );

  /** Probe a service's endpoint and record the result against it. */
  const testService = useCallback(
    async (service: RuntimeServiceId, url: string) => {
      const target = url.trim();
      if (!target) {
        setTestResults((previous) => ({
          ...previous,
          [service]: { ok: false, message: 'No endpoint configured for this service.' },
        }));
        return;
      }
      setBusyService(service);
      try {
        const result: RuntimeProbeResult = await probe.mutateAsync(target);
        setTestResults((previous) => ({
          ...previous,
          [service]: {
            ok: result.reachable,
            latencyMs: result.latencyMs,
            message: result.reachable
              ? `Answered in ${result.latencyMs} ms${result.status === undefined ? '' : ` (HTTP ${result.status})`}`
              : (result.error ?? 'No answer'),
          },
        }));
      } catch (error) {
        setTestResults((previous) => ({
          ...previous,
          [service]: { ok: false, message: error instanceof Error ? error.message : 'Probe failed' },
        }));
      } finally {
        setBusyService(null);
      }
    },
    [probe],
  );

  /** Re-probe every adapter. Not "start all" — see `docs/servers.md`. */
  const reconnectAll = useCallback(() => {
    connect.mutate(undefined, {
      onSuccess: () => pushToast('Re-probed every runtime'),
      onError: (error) => pushToast(error instanceof Error ? error.message : 'Reconnect failed'),
    });
  }, [connect, pushToast]);

  return {
    startService,
    stopService,
    restartService,
    testService,
    reconnectAll,
    reconnecting: connect.isPending,
    busyService,
    testResults,
    /** The panel's own confirm dialog, rendered by the root like every other owner. */
    dialog,
  };
}
