import type { JobEventType, RuntimeStatus, RuntimeType } from '@lofiaistudio/shared';
import { createLogger } from '../logger.js';
import type { EmitJobEvent } from './jobEvents.js';

const log = createLogger('runtime-watchdog');

/**
 * Runtime offline / online, **edge-triggered**.
 *
 * A runtime's health is a *level*, not an event: `GET /api/runtimes` says "Ollama is offline" every
 * time it is asked, so a job listening for "a runtime goes offline" wired straight to a poll would
 * run every thirty seconds for as long as the runtime stayed down. The watchdog keeps the previous
 * answer per runtime and emits only when it *changes* — which is what turns a level into the event
 * the design asks for.
 *
 * The first sighting of a runtime is a baseline, not a transition. Starting the server with Ollama
 * down is not "Ollama went offline", and emitting it would fire an offline job on every boot.
 */

export const RUNTIME_WATCHDOG_INTERVAL_MS = 30_000;

export interface RuntimeWatchdogDeps {
  /** `adapterRegistry.getStatuses`, injectable so a test needs no adapters. */
  getStatuses: () => Promise<RuntimeStatus[]>;
  emit: EmitJobEvent;
  intervalMs?: number;
  /**
   * Called on the same edge as `emit`, so a connectivity change can be *recorded* as well
   * as dispatched.
   *
   * A second listener rather than folding the recorder into `emit`: the dispatcher answers
   * "should a job run?", the recorder answers "what is this runtime's history?", and the
   * Servers panel needs the second even on an install with no jobs at all. It must never
   * throw — a failed record cannot be allowed to skip the emit.
   */
  onTransition?: (transition: RuntimeTransition) => void;
}

/** One connectivity change: which adapter, and the level it moved to. */
export interface RuntimeTransition {
  runtime: RuntimeType;
  connected: boolean;
  endpoint: string;
  modelCount: number;
}

export interface RuntimeWatchdog {
  /** One pass. Returns what it emitted, which is usually nothing. */
  check: () => Promise<JobEventType[]>;
  start: () => void;
  stop: () => void;
}

export function createRuntimeWatchdog(deps: RuntimeWatchdogDeps): RuntimeWatchdog {
  const intervalMs = deps.intervalMs ?? RUNTIME_WATCHDOG_INTERVAL_MS;
  /** The last connected-ness seen per runtime. Empty until the first pass. */
  const lastSeen = new Map<string, boolean>();
  let timer: ReturnType<typeof setInterval> | undefined;

  async function check(): Promise<JobEventType[]> {
    const statuses = await deps.getStatuses();
    const emitted: JobEventType[] = [];

    for (const status of statuses) {
      const was = lastSeen.get(status.type);
      lastSeen.set(status.type, status.connected);
      if (was === undefined || was === status.connected) continue;

      const type: JobEventType = status.connected ? 'runtime.online' : 'runtime.offline';
      emitted.push(type);
      await deps.emit({
        type,
        payload: {
          runtime: status.type,
          endpoint: status.endpoint,
          modelCount: status.models.length,
        },
      });
      // The same edge, recorded. Deliberately after the emit and wrapped: a recorder that
      // fails must not stop the event a job is waiting for.
      try {
        deps.onTransition?.({
          runtime: status.type,
          connected: status.connected,
          endpoint: status.endpoint,
          modelCount: status.models.length,
        });
      } catch (error) {
        log.warn(`Runtime transition listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return emitted;
  }

  return {
    check,

    start() {
      if (timer) return;
      timer = setInterval(() => {
        void check().catch((error) => {
          // A failed pass is not fatal: the next one re-reads the status and, because a failed pass
          // leaves `lastSeen` untouched, a transition that happened during it is still reported.
          log.warn(`Runtime watchdog pass failed: ${error instanceof Error ? error.message : String(error)}`);
        });
      }, intervalMs);
      // Never the reason the process stays alive.
      timer.unref?.();
    },

    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}
