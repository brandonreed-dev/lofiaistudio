import type { SocialInboundItem, SocialMetricsSnapshot } from '@lofiaistudio/shared';
import { SOCIAL_INBOX_RETENTION_DAYS, SOCIAL_METRICS_RETENTION_DAYS } from '@lofiaistudio/shared';
import { socialInboundRepository, socialMetricsRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';

const log = createLogger('social-retention');

/**
 * Retention for the two collections a sync pass grows without bound.
 *
 * The same three rules the usage and agent-run retention keep, because each of them is a way a prune
 * can eat data it should not:
 *
 *  - **The boundary row survives.** "Older than N days" means strictly older, so a row exactly at the
 *    cutoff is kept.
 *  - **A row whose clock cannot be parsed is kept.** An unreadable timestamp is not evidence of age.
 *  - **Nothing is rewritten when nothing is old enough**, so a boot-time prune on a fresh install is a
 *    read rather than a write.
 *
 * Inbound items go at 90 days (an audience conversation has stopped being actionable long before that);
 * audience snapshots at 180, matching `usageEvents`, which is the longest window the panel charts.
 */

/** Split items into those to keep and those to drop, by a `Date`-parseable field. */
export function splitByAge<T>(
  items: T[],
  at: (item: T) => string | undefined,
  cutoff: number,
): { keep: T[]; drop: T[] } {
  const keep: T[] = [];
  const drop: T[] = [];
  for (const item of items) {
    const value = at(item);
    const stamp = value ? Date.parse(value) : Number.NaN;
    if (!Number.isFinite(stamp)) {
      keep.push(item);
      continue;
    }
    if (stamp < cutoff) drop.push(item);
    else keep.push(item);
  }
  return { keep, drop };
}

/** Once a day: the windows are counted in days, so a faster sweep would only cost writes. */
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Run the prune at boot and once a day.
 *
 * The `startAgentRunRetention` shape: sweep on start (so a machine that was off for a fortnight
 * catches up immediately), then on a timer that is `unref()`ed so it cannot hold the process open.
 * A failed prune is logged and retried tomorrow — it must never take the server down.
 */
export function startSocialRetention(): () => void {
  const run = () => {
    try {
      pruneSocialHistory();
    } catch (error) {
      log.warn(`Social retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  run();
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}

/**
 * Prune the inbound feed and the audience snapshots. Returns how many rows went.
 *
 * The three rules from above, applied to both collections: older-than is strict, an unreadable clock
 * is kept, and a collection with nothing to drop is not rewritten.
 */
export function pruneSocialHistory(now: Date = new Date()): { inbound: number; snapshots: number } {
  const inboundCutoff = now.getTime() - SOCIAL_INBOX_RETENTION_DAYS * 86_400_000;
  const metricsCutoff = now.getTime() - SOCIAL_METRICS_RETENTION_DAYS * 86_400_000;

  const inbound = splitByAge<SocialInboundItem>(
    socialInboundRepository.list(),
    (item) => item.receivedAt,
    inboundCutoff,
  );
  if (inbound.drop.length > 0) socialInboundRepository.replace(inbound.keep);

  const snapshots = splitByAge<SocialMetricsSnapshot>(
    socialMetricsRepository.list(),
    (item) => item.capturedAt,
    metricsCutoff,
  );
  if (snapshots.drop.length > 0) socialMetricsRepository.replace(snapshots.keep);

  if (inbound.drop.length || snapshots.drop.length) {
    log.info(`Pruned ${inbound.drop.length} inbound items and ${snapshots.drop.length} snapshots`);
  }
  return { inbound: inbound.drop.length, snapshots: snapshots.drop.length };
}
