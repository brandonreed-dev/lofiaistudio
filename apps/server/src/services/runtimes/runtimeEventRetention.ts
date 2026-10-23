import type { RuntimeEvent } from '@lofiaistudio/shared';
import { runtimeEventRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';

const log = createLogger('runtime-events-retention');

/**
 * Retention for recorded runtime transitions.
 *
 * `runtimeEvents` is append-only and written on every launch, stop, crash and connectivity
 * change, so without a prune it grows for the life of the install. Thirty days is the
 * window the Servers panel's uptime strip shows, and it keeps the row count tiny — a
 * healthy install writes a handful of rows a day, not thousands.
 */

export const DEFAULT_RUNTIME_EVENT_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = DAY_MS;

/** Days to keep, from `RUNTIME_EVENT_RETENTION_DAYS`; a missing or invalid value means 30. */
export function runtimeEventRetentionDays(): number {
  const configured = Number(process.env.RUNTIME_EVENT_RETENTION_DAYS);
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_RUNTIME_EVENT_RETENTION_DAYS;
  return Math.floor(configured);
}

/**
 * Split rows at `cutoffMs`. The boundary row is kept — "older than 30 days" means strictly
 * older — and a row whose timestamp cannot be parsed is kept too: deleting data because its
 * clock is malformed is worse than retaining it (the `agentRunRetention` rule).
 */
export function splitRuntimeEventsByAge(
  events: RuntimeEvent[],
  cutoffMs: number,
): { kept: RuntimeEvent[]; removed: RuntimeEvent[] } {
  const kept: RuntimeEvent[] = [];
  const removed: RuntimeEvent[] = [];
  for (const event of events) {
    const at = Date.parse(event.at);
    if (Number.isFinite(at) && at < cutoffMs) removed.push(event);
    else kept.push(event);
  }
  return { kept, removed };
}

/** Drop transitions older than the window. A prune that removes nothing does not rewrite. */
export function pruneRuntimeEvents(options: { retentionDays?: number; now?: number } = {}): number {
  const days = options.retentionDays ?? runtimeEventRetentionDays();
  const now = options.now ?? Date.now();
  const { kept, removed } = splitRuntimeEventsByAge(runtimeEventRepository.list(), now - days * DAY_MS);
  if (removed.length === 0) return 0;
  runtimeEventRepository.replace(kept);
  return removed.length;
}

/**
 * Prune at boot, then once a day. Returns a stop function for the shutdown path; the timer
 * is unref'd so it is never the reason the process stays alive.
 */
export function startRuntimeEventRetention(): () => void {
  const run = () => {
    try {
      const removed = pruneRuntimeEvents();
      if (removed > 0) log.info(`Pruned ${removed} runtime event(s) older than ${runtimeEventRetentionDays()} days`);
    } catch (error) {
      // A failed prune must not take the server down; it retries tomorrow.
      log.warn(`Runtime event retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  run();
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
