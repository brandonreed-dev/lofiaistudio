import { describe, expect, it } from 'vitest';
import {
  currentEventOrigin,
  JOB_EVENT_COOLDOWN_MS,
  JOB_EVENT_MAX_DEPTH,
  JobEventLedger,
  withEventOrigin,
  type EventOrigin,
} from './eventLedger.js';

/**
 * The guards that stop a job event from firing itself.
 *
 * This file is the reason wiring `workflow.run.failed` is not a fork bomb: the event is caused by
 * the work a job does, so the job that failed is the job the event would fire.
 */

describe('the event origin context', () => {
  it('is absent outside a run', () => {
    expect(currentEventOrigin()).toBeUndefined();
  });

  it('is visible inside the work, even after an await', async () => {
    const seen = await withEventOrigin({ jobId: 'job-1', depth: 1 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return currentEventOrigin();
    });

    expect(seen).toEqual({ jobId: 'job-1', depth: 1 });
  });

  it('is restored once the work settles', async () => {
    await withEventOrigin({ jobId: 'job-1', depth: 1 }, async () => undefined);

    expect(currentEventOrigin()).toBeUndefined();
  });

  it('keeps two concurrent runs apart', async () => {
    const seen: (EventOrigin | undefined)[] = [];

    await Promise.all([
      withEventOrigin({ jobId: 'job-a', depth: 1 }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(currentEventOrigin());
      }),
      withEventOrigin({ jobId: 'job-b', depth: 2 }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        seen.push(currentEventOrigin());
      }),
    ]);

    // Sorted, because the two finishes are ordered by their own timers rather than by the test.
    expect(seen.sort((a, b) => (a?.jobId ?? '').localeCompare(b?.jobId ?? ''))).toEqual([
      { jobId: 'job-a', depth: 1 },
      { jobId: 'job-b', depth: 2 },
    ]);
  });
});

describe('JobEventLedger', () => {
  /** A ledger whose clock the test drives, so a cooldown never has to be waited out. */
  function ledgerAt(clock: { now: number }, options: { cooldownMs?: number; maxDepth?: number } = {}) {
    return new JobEventLedger({
      now: () => clock.now,
      cooldownMs: options.cooldownMs ?? 1000,
      maxDepth: options.maxDepth ?? 3,
    });
  }

  it('admits a root event and starts the chain at depth one', () => {
    const clock = { now: 0 };
    const admission = ledgerAt(clock).admit('job-1', { type: 'webhook.received' });

    expect(admission.allowed).toBe(true);
    expect(admission.origin).toEqual({ jobId: 'job-1', depth: 1 });
  });

  it('refuses a job whose own run caused the event', () => {
    const clock = { now: 0 };
    const admission = ledgerAt(clock).admit('job-1', {
      type: 'workflow.run.failed',
      origin: { jobId: 'job-1', depth: 1 },
    });

    expect(admission).toEqual({ allowed: false, reason: 'its own run caused this event' });
  });

  it('admits a different job for the same event, one link deeper', () => {
    const clock = { now: 0 };
    const admission = ledgerAt(clock).admit('job-2', {
      type: 'workflow.run.failed',
      origin: { jobId: 'job-1', depth: 1 },
    });

    expect(admission.allowed).toBe(true);
    expect(admission.origin).toEqual({ jobId: 'job-2', depth: 2 });
  });

  it('stops a chain that has gone round enough times', () => {
    const clock = { now: 0 };
    const ledger = ledgerAt(clock, { maxDepth: 3 });

    // A→B→A→B is never a direct self-trigger, so only the depth limit ends it.
    expect(ledger.admit('job-b', { type: 'workflow.run.failed', origin: { jobId: 'job-a', depth: 2 } }).allowed).toBe(
      true,
    );
    expect(ledger.admit('job-b', { type: 'workflow.run.failed', origin: { jobId: 'job-a', depth: 3 } })).toEqual({
      allowed: false,
      reason: 'cause chain reached 3 links',
    });
  });

  it('drops a second dispatch inside the cooldown, and allows it after', () => {
    const clock = { now: 0 };
    const ledger = ledgerAt(clock, { cooldownMs: 1000 });
    ledger.record('job-1');

    expect(ledger.admit('job-1', { type: 'runtime.offline' })).toEqual({
      allowed: false,
      reason: 'still inside its cooldown',
    });

    clock.now = 1000;
    expect(ledger.admit('job-1', { type: 'runtime.offline' }).allowed).toBe(true);
  });

  it("leaves another job's cooldown alone", () => {
    const clock = { now: 0 };
    const ledger = ledgerAt(clock);
    ledger.record('job-1');

    // A burst is contained per job: one job cooling down must not silence the rest.
    expect(ledger.admit('job-2', { type: 'runtime.offline' }).allowed).toBe(true);
  });

  it('re-arms every cooldown on clear', () => {
    const clock = { now: 0 };
    const ledger = ledgerAt(clock);
    ledger.record('job-1');
    ledger.clear();

    expect(ledger.admit('job-1', { type: 'runtime.offline' }).allowed).toBe(true);
  });

  it('has defaults that bound a chain without silencing a legitimate one', () => {
    // Four links deep is refused; a cooldown long enough to contain a burst, short enough that a
    // second genuine failure a minute later still gets through.
    expect(JOB_EVENT_MAX_DEPTH).toBe(3);
    expect(JOB_EVENT_COOLDOWN_MS).toBe(30_000);
  });
});
