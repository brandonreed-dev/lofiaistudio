import { AsyncLocalStorage } from 'node:async_hooks';
import type { JobEventType } from '@lofiaistudio/shared';

/**
 * The guards that stop a job event from firing itself.
 *
 * Several events are *caused by the work a job does*. The dispatcher's own example is the worst:
 * "a workflow run fails → run a workflow" fires itself the moment that workflow fails, and
 * "a generation produces an output → run a job" fires itself for every file the job writes. Left
 * alone, wiring either is a fork bomb.
 *
 * Three guards, and they cover different shapes:
 *
 *  1. **A job may not be fired by an event its own run caused.** The precise case, and it is
 *     caught before anything starts.
 *  2. **A cause chain is capped.** A→B→A→B repeats without ever being a direct self-trigger, so a
 *     depth limit stops it after `maxDepth` links.
 *  3. **A per-job cooldown.** The first two bound *depth*; neither bounds *breadth*. One event that
 *     matches fifty jobs, each of which emits an event matching fifty more, is a storm rather than a
 *     loop, and only a rate limit on each job contains it.
 *
 * The origin travels in an `AsyncLocalStorage`, because the work that causes an event is a *run*,
 * and a run is an async call chain with no other thread to hang context on. A run started by the
 * tick, by *Run now* or by an HTTP call has no origin — it is the root of its own chain.
 */

/** Where an event came from: the job whose run caused it, and how deep the chain is. */
export interface EventOrigin {
  /** The job whose run caused this event. */
  jobId: string;
  /** Links in the cause chain. A root event is depth 0; the run it dispatches is depth 1. */
  depth: number;
}

/** One thing that happened, as the dispatcher sees it. */
export interface JobEvent {
  type: JobEventType;
  /** Passed to the run as its `input`, so a downstream node can read what happened. */
  payload?: Record<string, unknown>;
  origin?: EventOrigin | undefined;
}

const originStorage = new AsyncLocalStorage<EventOrigin>();

/** The origin of the work this async context belongs to, if any. */
export function currentEventOrigin(): EventOrigin | undefined {
  return originStorage.getStore();
}

/**
 * Run `work` with `origin` visible to every emit site inside it.
 *
 * `run` rather than a setter: the context is restored when the promise settles, so two dispatches
 * running at once cannot see each other's origin.
 */
export function withEventOrigin<T>(origin: EventOrigin, work: () => Promise<T>): Promise<T> {
  return originStorage.run(origin, work);
}

/** Whether a job may be fired for an event, and why not when it may not. */
export interface Admission {
  allowed: boolean;
  /** The origin the dispatched run should carry. Present only when allowed. */
  origin?: EventOrigin;
  /** A short phrase for the log line, when refused. */
  reason?: string;
}

export interface JobEventLedgerOptions {
  /** The clock, injectable so a cooldown is testable without waiting. */
  now?: () => number;
  /** How long one job waits between dispatched runs. */
  cooldownMs?: number;
  /** How many links a cause chain may have before it is refused. */
  maxDepth?: number;
}

/**
 * How long one job waits between *dispatched* runs.
 *
 * A burst is dropped rather than queued: a queue would need its own bound, and a job that reacts to
 * failures firing three times in a second is not more useful than firing once. Manual runs do not
 * consult the ledger at all — pressing Run is a person, not a storm.
 */
export const JOB_EVENT_COOLDOWN_MS = 30_000;

/**
 * How many links a cause chain may have.
 *
 * Three is already a suspicious chain (a failing job that triggers a job that fails); the fourth
 * link is refused.
 */
export const JOB_EVENT_MAX_DEPTH = 3;

/**
 * The dispatcher's memory: when each job last fired, and the rules above.
 *
 * In memory on purpose. A restart re-arms every cooldown, which is the safe direction — the guards
 * exist to stop a storm, not to enforce a contract — and it means nothing is persisted for a
 * feature that is off until a source emits an event.
 */
export class JobEventLedger {
  private readonly lastFiredAt = new Map<string, number>();
  private readonly now: () => number;
  private readonly cooldownMs: number;
  private readonly maxDepth: number;

  constructor(options: JobEventLedgerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.cooldownMs = options.cooldownMs ?? JOB_EVENT_COOLDOWN_MS;
    this.maxDepth = options.maxDepth ?? JOB_EVENT_MAX_DEPTH;
  }

  /** Whether `jobId` may be fired for `event`. */
  admit(jobId: string, event: JobEvent): Admission {
    const origin = event.origin;
    if (origin?.jobId === jobId) {
      return { allowed: false, reason: 'its own run caused this event' };
    }
    if ((origin?.depth ?? 0) >= this.maxDepth) {
      return { allowed: false, reason: `cause chain reached ${this.maxDepth} links` };
    }
    const last = this.lastFiredAt.get(jobId);
    if (last !== undefined && this.now() - last < this.cooldownMs) {
      return { allowed: false, reason: 'still inside its cooldown' };
    }
    return { allowed: true, origin: { jobId, depth: (origin?.depth ?? 0) + 1 } };
  }

  /** Record that `jobId` fired, which starts its cooldown. */
  record(jobId: string): void {
    this.lastFiredAt.set(jobId, this.now());
  }

  /** Forget every cooldown. Used by the tests, and by a manual "run it anyway". */
  clear(): void {
    this.lastFiredAt.clear();
  }
}
