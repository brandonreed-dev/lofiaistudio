import { newId } from '@lofiaistudio/shared';
import type { SkillRun, SkillRunStatus, SkillRunTrigger } from '@lofiaistudio/shared';
import { activityRepository, skillRunRepository } from '../repositories/index.js';
import { skillRunActivityEvent } from '../activity/skillRunActivity.js';
import { createLogger } from '../logger.js';

/**
 * Recording for skill executions.
 *
 * The direct analogue of `services/agents/agentRunRecorder.ts`, for the same reason:
 * one write path (`recordSkillRun`), one wrapper for the common "time it, record how it
 * ended, re-throw" shape (`measureSkillRun`), and an `onRecord` seam so a second row is
 * written from *this* measurement rather than from a second clock.
 *
 * Three rules carried over from the usage and agent-run recorders:
 *
 * - **A duration is stored only when one was measured.** Absent means "not measured";
 *   never zero, and the panel's average counts what it has.
 * - **A failure is recorded too**, with its duration — the request was attempted.
 * - **A skip is neither success nor failure.** A disabled or missing skill in a workflow
 *   did nothing, so it stays in the total but out of the success rate.
 *
 * There is deliberately **no start/finish pair and no listener seam**, unlike the agent
 * recorder: nothing observes a skill mid-run (no "working now" list, no cancel), and no
 * feature subscribes to a finished skill run yet. A seam nothing reads is the "setting
 * with no effect" the Jobs panel's docs warn about.
 */

const log = createLogger('skill-runs');

/**
 * Drop `undefined` values, so an absent field is absent rather than `undefined`.
 *
 * The mapped type matters: this repo compiles with `exactOptionalPropertyTypes`, so a
 * spread whose property type is `number | undefined` is *not* assignable to an optional
 * `number` field. `NonNullable` is what makes the result a genuine partial.
 */
function optional<T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) out[key] = value;
  }
  return out as { [K in keyof T]?: NonNullable<T[K]> };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolve<T, V>(value: V | ((result: T) => V) | undefined, result: T): V | undefined {
  return typeof value === 'function' ? (value as (result: T) => V)(result) : value;
}

/** What a recorded run needs to know, whatever its outcome. */
export interface SkillRunInput {
  skillId: string;
  /** The name as it was when it ran — stored, so a deleted skill keeps its history. */
  skillName: string;
  trigger: SkillRunTrigger;
  /** The HTTP response status, when the caller already has it. */
  httpStatus?: number;
  error?: string;
  workflowId?: string;
  workflowRunId?: string;
  nodeId?: string;
  agentId?: string;
  sessionId?: string;
  /**
   * The project the skill was used in, resolved by the caller.
   *
   * The recorder cannot work it out: the same skill runs from a panel, an agent and a workflow, and
   * only the caller knows which project that surface was in. Absent means the run predates project
   * scoping (or the caller had nothing to resolve), which reads as `Internal`.
   */
  projectId?: string;
}

/**
 * A run whose outcome the caller already knows.
 *
 * Two callers use this rather than `measureSkillRun`: a workflow node recording a
 * **skip** (nothing was attempted, so there is no duration), and a caller that timed the
 * work itself and does not want a second clock a few milliseconds off.
 */
export interface SkillRunRecord extends SkillRunInput {
  status: SkillRunStatus;
  /** When the work started. Defaults to now, for an instantaneous record. */
  startedAt?: string;
  /** An already-measured duration. Omitted means "not measured". */
  durationMs?: number;
}

/** Write one finished run. The single write path; the Activity row is derived from it. */
export function recordSkillRun(input: SkillRunRecord): SkillRun {
  const run: SkillRun = {
    id: newId(),
    skillId: input.skillId,
    skillName: input.skillName,
    trigger: input.trigger,
    status: input.status,
    startedAt: input.startedAt ?? new Date().toISOString(),
    ...optional({
      // A negative or non-finite duration is not a measurement. A clock that moved
      // backwards must leave the field absent rather than clamp to a plausible `0`,
      // which would read as "it ran instantly".
      durationMs:
        input.durationMs === undefined || !Number.isFinite(input.durationMs) || input.durationMs < 0
          ? undefined
          : Math.round(input.durationMs),
      httpStatus: input.httpStatus,
      error: input.error,
      workflowId: input.workflowId,
      workflowRunId: input.workflowRunId,
      nodeId: input.nodeId,
      agentId: input.agentId,
      sessionId: input.sessionId,
      projectId: input.projectId,
    }),
  };

  skillRunRepository.add(run);
  recordActivity(run);
  return run;
}

/** What a measured run needs to know before it starts, plus its result selectors. */
export interface MeasuredSkillRun<T> {
  skillId: string;
  skillName: string;
  trigger: SkillRunTrigger;
  /** A fixed status, or a selector over the result (an HTTP call knows it only after). */
  httpStatus?: number | ((result: T) => number | undefined);
  workflowId?: string;
  workflowRunId?: string;
  nodeId?: string;
  agentId?: string;
  sessionId?: string;
  /** The project the caller resolved (see `SkillRunInput.projectId`). */
  projectId?: string;
  /**
   * Called once with the recorded row — completed **or** failed. The Activity log uses
   * this so a skill's event carries the same `durationMs`/`status` this row does,
   * measured once.
   */
  onRecord?: (run: SkillRun, result?: T) => void;
}

/**
 * Run `fn`, record one completed or failed run with its measured duration, and
 * return/re-throw.
 *
 * A throw is recorded as `failed` with the same timing: the attempt happened, and a
 * panel that only counted successes could not report a success *rate*.
 */
export async function measureSkillRun<T>(meta: MeasuredSkillRun<T>, fn: () => Promise<T>): Promise<T> {
  const { httpStatus: httpStatusSpec, onRecord, ...input } = meta;
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();

  try {
    const result = await fn();
    const httpStatus = resolve(httpStatusSpec, result);
    const run = recordSkillRun({
      ...input,
      status: 'completed',
      startedAt,
      durationMs: Date.now() - startedMs,
      ...(httpStatus !== undefined ? { httpStatus } : {}),
    });
    onRecord?.(run, result);
    return result;
  } catch (error) {
    const run = recordSkillRun({
      ...input,
      status: 'failed',
      startedAt,
      durationMs: Date.now() - startedMs,
      error: errorMessage(error),
    });
    onRecord?.(run);
    throw error;
  }
}

/**
 * Log one activity row for a finished run.
 *
 * Deliberately here rather than at each call site: three surfaces execute skills, and a
 * run that went unlogged on one of them would make the Activity panel's `skill.*` filter
 * quietly incomplete. A logging failure must never fail the run — the run row is the
 * record of truth and the log line is a convenience over it.
 */
function recordActivity(run: SkillRun): void {
  try {
    activityRepository.add({
      ...skillRunActivityEvent(run),
      id: newId(),
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    log.warn(`Could not log skill run ${run.id}: ${errorMessage(error)}`);
  }
}
