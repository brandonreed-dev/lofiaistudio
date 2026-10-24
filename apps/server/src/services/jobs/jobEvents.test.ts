import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { captureLogs } from '../../test-utils/logCapture.js';
import type { JobEvent } from './eventLedger.js';

/**
 * Tests for the process-wide seam between a job event and the thing that emits it.
 *
 * It sat at 61/33 and the uncovered part was the whole wiring: both source listeners, the
 * swallow-on-failure guard and `getJobEventDispatcher`. `jobEventWiring.test.ts` covers the
 * subsystem end to end through a workflow run, which reaches `installJobEvents` and
 * `emitJobEvent` but never the two sources — they fire from an agent run finishing and a
 * generation being archived, so they are driven here from those two call sites.
 *
 * What is pinned is the contract, not the plumbing: a source is mid-work when it emits (inside
 * a workflow run's `try`, inside a request handler), so `emitJobEvent` must never throw and
 * never reject, a failing dispatch must be logged rather than propagated, and the listeners
 * must be registered **once for the process** however many times the app is built.
 */

let jobEvents: typeof import('./jobEvents.js');
let recorder: typeof import('../agents/agentRunRecorder.js');
let outputs: typeof import('../outputs.js');
let repos: typeof import('../repositories/index.js');
let root: string;

/** A stand-in dispatcher that records what it was handed. */
function dispatcher(ids: string[] = ['job-1']) {
  const dispatch = vi.fn(async (_event: JobEvent) => ids);
  return { dispatch, ledger: {} as never };
}

/** The event the dispatcher was given. */
function dispatched(dispatch: ReturnType<typeof vi.fn>, index = 0): JobEvent {
  return dispatch.mock.calls[index]?.[0] as JobEvent;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-job-events-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  jobEvents = await import('./jobEvents.js');
  recorder = await import('../agents/agentRunRecorder.js');
  outputs = await import('../outputs.js');
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  jobEvents.resetJobEvents();
  await cleanupIsolatedStore(root);
});

afterEach(() => {
  // The listeners and the installed dispatcher are process state, so every test starts from
  // the same place — which is also what `resetJobEvents` exists for.
  jobEvents.resetJobEvents();
});

describe('emitJobEvent', () => {
  it('is a no-op before a dispatcher is installed', async () => {
    // The state any unit test that imports an emit site is in.
    await expect(jobEvents.emitJobEvent({ type: 'workflow.run.failed' })).resolves.toEqual([]);
    expect(jobEvents.getJobEventDispatcher()).toBeUndefined();
  });

  it('hands the event to the installed dispatcher and answers with its ids', async () => {
    const next = dispatcher(['job-a', 'job-b']);
    jobEvents.installJobEvents(next as never);

    await expect(
      jobEvents.emitJobEvent({ type: 'workflow.run.failed', payload: { workflowId: 'w1' } }),
    ).resolves.toEqual(['job-a', 'job-b']);

    expect(dispatched(next.dispatch)).toMatchObject({
      type: 'workflow.run.failed',
      payload: { workflowId: 'w1' },
    });
    expect(jobEvents.getJobEventDispatcher()).toBe(next);
  });

  it('swallows a failing dispatch, because the source is mid-work', async () => {
    const logs = captureLogs('error');
    const next = {
      dispatch: vi.fn(async () => Promise.reject(new Error('the ledger is closed'))),
      ledger: {} as never,
    };
    jobEvents.installJobEvents(next as never);

    try {
      // Not a rejection: a workflow run must not be marked failed because a job could not start.
      await expect(jobEvents.emitJobEvent({ type: 'agent.run.failed' })).resolves.toEqual([]);
      expect(logs.messages()).toContain('Could not dispatch agent.run.failed');
    } finally {
      logs.restore();
    }
  });
});

describe('the wired sources', () => {
  it('turns a failed agent run into an `agent.run.failed` event', async () => {
    repos.agentRepository.add({ id: 'agent-1', name: 'Scout' } as never);
    const next = dispatcher();
    jobEvents.installJobEvents(next as never);

    const { run } = recorder.startAgentRun({
      agentId: 'agent-1',
      label: 'summarise the inbox',
      trigger: 'schedule',
      modelId: 'gemma3:4b',
      scheduleId: 'sched-1',
    });
    recorder.failAgentRun(run.id, new Error('the runtime is not running'));

    await vi.waitFor(() => expect(next.dispatch).toHaveBeenCalledTimes(1));

    expect(dispatched(next.dispatch)).toEqual({
      type: 'agent.run.failed',
      payload: {
        runId: run.id,
        agentId: 'agent-1',
        // The name from the agent row, not the id.
        agentName: 'Scout',
        label: 'summarise the inbox',
        error: 'the runtime is not running',
        // Present only because the run came from a schedule.
        scheduleId: 'sched-1',
      },
      origin: undefined,
    });
  });

  it('falls back to the agent id and an empty error, and omits an absent schedule', async () => {
    const next = dispatcher();
    jobEvents.installJobEvents(next as never);

    // No agent row for this id, and a failure that carries no message.
    const { run } = recorder.startAgentRun({ agentId: 'agent-gone', label: 'tidy up', trigger: 'chat', modelId: 'm1' });
    recorder.finishAgentRun(run.id, { status: 'failed' });

    await vi.waitFor(() => expect(next.dispatch).toHaveBeenCalledTimes(1));

    const event = dispatched(next.dispatch);
    expect(event.payload).toEqual({
      runId: run.id,
      agentId: 'agent-gone',
      agentName: 'agent-gone',
      label: 'tidy up',
      error: '',
    });
    expect(event.payload).not.toHaveProperty('scheduleId');
  });

  it('ignores a run that did not fail', async () => {
    // The design asked for "an agent run fails"; the completed case is a job trigger nobody
    // has asked for, so it must stay silent rather than becoming a second vocabulary.
    const next = dispatcher();
    jobEvents.installJobEvents(next as never);

    const { run } = recorder.startAgentRun({
      agentId: 'agent-1',
      label: 'done well',
      trigger: 'manual',
      modelId: 'm1',
    });
    recorder.finishAgentRun(run.id, { status: 'completed', rounds: 2 });

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(next.dispatch).not.toHaveBeenCalled();
  });

  it('turns an archived generation into an `output.created` event', async () => {
    const next = dispatcher();
    jobEvents.installJobEvents(next as never);

    const url = outputs.persistOutputBytes('images', Buffer.from('not really a png'));

    await vi.waitFor(() => expect(next.dispatch).toHaveBeenCalledTimes(1));

    // One event per generation, not per file, and the count rides along for the job's input.
    expect(dispatched(next.dispatch)).toEqual({
      type: 'output.created',
      payload: { kind: 'images', files: [url], count: 1 },
      origin: undefined,
    });
  });

  it('registers the sources once, however many times the dispatcher is installed', async () => {
    // The app is built per test and per request in some suites; a listener per install would
    // emit each event several times over.
    const first = dispatcher();
    const second = dispatcher();
    jobEvents.installJobEvents(first as never);
    jobEvents.installJobEvents(second as never);

    const { run } = recorder.startAgentRun({ agentId: 'agent-1', label: 'boom', trigger: 'manual', modelId: 'm1' });
    recorder.failAgentRun(run.id, new Error('boom'));

    await vi.waitFor(() => expect(second.dispatch).toHaveBeenCalledTimes(1));
    // The newest dispatcher answers, and the one it replaced is not asked at all.
    expect(first.dispatch).not.toHaveBeenCalled();
  });

  it('detaches the sources and the dispatcher on reset, and re-attaches on a new install', async () => {
    const first = dispatcher();
    jobEvents.installJobEvents(first as never);

    jobEvents.resetJobEvents();
    expect(jobEvents.getJobEventDispatcher()).toBeUndefined();

    // Nothing is listening any more, so a failed run emits into the void…
    const { run } = recorder.startAgentRun({ agentId: 'agent-1', label: 'boom', trigger: 'manual', modelId: 'm1' });
    recorder.failAgentRun(run.id, new Error('boom'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(first.dispatch).not.toHaveBeenCalled();

    // …and a fresh install subscribes again, rather than leaving the seam dead.
    const second = dispatcher();
    jobEvents.installJobEvents(second as never);
    const { run: again } = recorder.startAgentRun({
      agentId: 'agent-1',
      label: 'boom again',
      trigger: 'manual',
      modelId: 'm1',
    });
    recorder.failAgentRun(again.id, new Error('boom again'));

    await vi.waitFor(() => expect(second.dispatch).toHaveBeenCalledTimes(1));
  });
});
