import type { UsageEvent } from '@lofiaistudio/shared';
import { usageEventRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';

const log = createLogger('usage-retention');

/**
 * Retention for recorded usage.
 *
 * `usageEvents` is append-only and nothing else deletes from it, so without a
 * prune the collection grows for the life of the install. Six months is enough
 * history for the Dashboard's longest range (90 days) plus a comparison window,
 * and it keeps the row count bounded for a local SQLite file.
 */

export const DEFAULT_USAGE_RETENTION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = DAY_MS;

/** Days to keep, from `USAGE_RETENTION_DAYS`; a missing or invalid value means the 180-day default. */
export function usageRetentionDays(): number {
  const configured = Number(process.env.USAGE_RETENTION_DAYS);
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_USAGE_RETENTION_DAYS;
  return Math.floor(configured);
}

/**
 * Split rows at `cutoffMs`. The boundary row is kept: "older than 180 days"
 * means strictly older. A row whose timestamp cannot be parsed is also kept —
 * deleting data because its clock is malformed is worse than retaining it.
 */
export function splitUsageEventsByAge(
  events: UsageEvent[],
  cutoffMs: number,
): { kept: UsageEvent[]; removed: UsageEvent[] } {
  const kept: UsageEvent[] = [];
  const removed: UsageEvent[] = [];
  for (const event of events) {
    const at = Date.parse(event.createdAt);
    if (Number.isFinite(at) && at < cutoffMs) removed.push(event);
    else kept.push(event);
  }
  return { kept, removed };
}

/**
 * Drop rows older than the retention window. Returns how many went; a prune
 * that removes nothing does not rewrite the collection.
 */
export function pruneUsageEvents(options: { retentionDays?: number; now?: number } = {}): number {
  const days = options.retentionDays ?? usageRetentionDays();
  const now = options.now ?? Date.now();
  const { kept, removed } = splitUsageEventsByAge(usageEventRepository.list(), now - days * DAY_MS);
  if (removed.length === 0) return 0;
  usageEventRepository.replace(kept);
  return removed.length;
}

/**
 * Prune at boot and once a day after that. Returns a stop function for the
 * server's shutdown path. The timer is unref'd so it never keeps the process
 * alive on its own.
 */
export function startUsageRetention(): () => void {
  const run = () => {
    try {
      const removed = pruneUsageEvents();
      if (removed > 0) log.info(`Pruned ${removed} usage event(s) older than ${usageRetentionDays()} days`);
    } catch (error) {
      // A failed prune must not take the server down; it retries tomorrow.
      log.warn(`Usage retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  run();
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
