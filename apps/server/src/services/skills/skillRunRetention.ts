import type { SkillRun } from '@lofiaistudio/shared';
import { skillRunRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';

const log = createLogger('skill-runs-retention');

/**
 * Retention for recorded skill runs.
 *
 * `skillRuns` is append-only and written on a hot path — every workflow `skill` node,
 * every agent tool call and every panel Test run produces a row — so without a prune the
 * collection grows for the life of the install. Ninety days matches `agentRuns`: it
 * covers the longest window the Skills panel shows (7 days plus its comparison window)
 * with room for the Dashboard's 90-day range, and keeps the row count bounded for a
 * local SQLite file.
 *
 * There is **no orphan sweep**, unlike `agentRunRetention`: a skill run row is written
 * when the work finishes, so no row can be left `running` by a crash.
 */

export const DEFAULT_SKILL_RUN_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = DAY_MS;

/** Days to keep, from `SKILL_RUN_RETENTION_DAYS`; a missing or invalid value means 90. */
export function skillRunRetentionDays(): number {
  const configured = Number(process.env.SKILL_RUN_RETENTION_DAYS);
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_SKILL_RUN_RETENTION_DAYS;
  return Math.floor(configured);
}

/**
 * Split rows at `cutoffMs`. The boundary row is kept — "older than 90 days" means
 * strictly older — and a row whose timestamp cannot be parsed is kept too: deleting data
 * because its clock is malformed is worse than retaining it.
 */
export function splitSkillRunsByAge(runs: SkillRun[], cutoffMs: number): { kept: SkillRun[]; removed: SkillRun[] } {
  const kept: SkillRun[] = [];
  const removed: SkillRun[] = [];
  for (const run of runs) {
    const at = Date.parse(run.startedAt);
    if (Number.isFinite(at) && at < cutoffMs) removed.push(run);
    else kept.push(run);
  }
  return { kept, removed };
}

/**
 * Drop runs older than the retention window. Returns how many went; a prune that removes
 * nothing does not rewrite the collection.
 */
export function pruneSkillRuns(options: { retentionDays?: number; now?: number } = {}): number {
  const days = options.retentionDays ?? skillRunRetentionDays();
  const now = options.now ?? Date.now();
  const { kept, removed } = splitSkillRunsByAge(skillRunRepository.list(), now - days * DAY_MS);
  if (removed.length === 0) return 0;
  skillRunRepository.replace(kept);
  return removed.length;
}

/**
 * Prune at boot, then once a day. Returns a stop function for the server's shutdown
 * path. The timer is unref'd so it never keeps the process alive.
 */
export function startSkillRunRetention(): () => void {
  const run = () => {
    try {
      const removed = pruneSkillRuns();
      if (removed > 0) log.info(`Pruned ${removed} skill run(s) older than ${skillRunRetentionDays()} days`);
    } catch (error) {
      // A failed prune must not take the server down; it retries tomorrow.
      log.warn(`Skill run retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  run();
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
