import type { AgentRun } from '@lofiaistudio/shared';
import { agentRunRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import { sweepOrphanedRuns } from './agentRunRecorder.js';

const log = createLogger('agent-runs-retention');

/**
 * Retention for recorded agent runs.
 *
 * `agentRuns` is append-only and written on a hot path — every channel reply, room
 * turn and agent chat message produces a row — so without a prune the collection
 * grows for the life of the install. Ninety days covers the longest window the
 * Agents panel shows (7 days plus its comparison window) with plenty of room for
 * the Dashboard's 30/90-day ranges, and keeps the row count bounded.
 *
 * The boot pass also closes runs this process is not holding (`sweepOrphanedRuns`),
 * which is the other half of "a run never sits running for ever".
 */

export const DEFAULT_AGENT_RUN_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = DAY_MS;

/** Days to keep, from `AGENT_RUN_RETENTION_DAYS`; a missing or invalid value means 90. */
export function agentRunRetentionDays(): number {
  const configured = Number(process.env.AGENT_RUN_RETENTION_DAYS);
  if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_AGENT_RUN_RETENTION_DAYS;
  return Math.floor(configured);
}

/**
 * Split rows at `cutoffMs`. The boundary row is kept — "older than 90 days" means
 * strictly older — and a row whose timestamp cannot be parsed is kept too:
 * deleting data because its clock is malformed is worse than retaining it.
 */
export function splitAgentRunsByAge(runs: AgentRun[], cutoffMs: number): { kept: AgentRun[]; removed: AgentRun[] } {
  const kept: AgentRun[] = [];
  const removed: AgentRun[] = [];
  for (const run of runs) {
    const at = Date.parse(run.startedAt);
    if (Number.isFinite(at) && at < cutoffMs) removed.push(run);
    else kept.push(run);
  }
  return { kept, removed };
}

/**
 * Drop runs older than the retention window. Returns how many went; a prune that
 * removes nothing does not rewrite the collection.
 */
export function pruneAgentRuns(options: { retentionDays?: number; now?: number } = {}): number {
  const days = options.retentionDays ?? agentRunRetentionDays();
  const now = options.now ?? Date.now();
  const { kept, removed } = splitAgentRunsByAge(agentRunRepository.list(), now - days * DAY_MS);
  if (removed.length === 0) return 0;
  agentRunRepository.replace(kept);
  return removed.length;
}

/**
 * Prune and sweep at boot, then once a day. Returns a stop function for the
 * server's shutdown path. The timer is unref'd so it never keeps the process alive.
 */
export function startAgentRunRetention(): () => void {
  const run = () => {
    try {
      const closed = sweepOrphanedRuns();
      if (closed > 0) log.info(`Closed ${closed} orphaned agent run(s)`);
      const removed = pruneAgentRuns();
      if (removed > 0) log.info(`Pruned ${removed} agent run(s) older than ${agentRunRetentionDays()} days`);
    } catch (error) {
      // A failed prune must not take the server down; it retries tomorrow.
      log.warn(`Agent run retention failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  run();
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
