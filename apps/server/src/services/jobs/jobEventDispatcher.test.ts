import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskSchedule, WorkflowRun } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The job-event dispatcher.
 *
 * This is where `trigger: 'event'` becomes a thing that happens, and where the guards that keep it
 * from firing itself live. Two properties matter beyond "it runs the job": the event's payload
 * reaches the run, and the run happens *inside* the origin context — which is what lets a nested
 * event be refused as self-caused rather than starting a loop.
 */

let createJobEventDispatcher: typeof import('./jobEventDispatcher.js').createJobEventDispatcher;
let matchingEventSchedules: typeof import('./jobEventDispatcher.js').matchingEventSchedules;
let JobEventLedger: typeof import('./eventLedger.js').JobEventLedger;
let currentEventOrigin: typeof import('./eventLedger.js').currentEventOrigin;
let repos: typeof import('../repositories/index.js');
let root: string;

const run: WorkflowRun = {
  id: 'run-1',
  workflowId: 'w1',
  workflowName: 'Nightly',
  status: 'completed',
  trigger: 'task',
  startedAt: '2026-01-01T00:00:00.000Z',
  completedAt: '2026-01-01T00:05:00.000Z',
};

const adapterRegistry = { findModel: vi.fn(), get: () => undefined };

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module resolves its path at
  // import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-job-events-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createJobEventDispatcher, matchingEventSchedules } = await import('./jobEventDispatcher.js'));
  ({ JobEventLedger, currentEventOrigin } = await import('./eventLedger.js'));
  repos = await import('../repositories/index.js');

  repos.workflowRepository.add({ id: 'w1', name: 'Nightly', project: '' } as never);

  // Seeded once: `add` appends, so doing this per test would duplicate the rows. Each test uses the
  // id it needs.
  const jobs: TaskSchedule[] = [
    { id: 'evt-webhook', name: 'On webhook', workflowId: 'w1', trigger: 'event', event: 'webhook.received' },
    { id: 'evt-off', name: 'Paused', workflowId: 'w1', trigger: 'event', event: 'webhook.received' },
    { id: 'evt-other', name: 'On offline', workflowId: 'w1', trigger: 'event', event: 'runtime.offline' },
    { id: 'evt-no-target', name: 'Targetless', trigger: 'event', event: 'webhook.received' },
  ].map((job, index) => ({
    ...job,
    enabled: job.id !== 'evt-off',
    createdAt: `2026-01-01T00:00:0${index}.000Z`,
    updatedAt: `2026-01-01T00:00:0${index}.000Z`,
  }));

  for (const job of jobs) repos.taskScheduleRepository.add(job);
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A dispatcher with a fresh ledger, unless the test needs to share one. */
function dispatcher(runWorkflow = vi.fn(async () => run), ledger = new JobEventLedger()) {
  return {
    runWorkflow,
    instance: createJobEventDispatcher({ adapterRegistry: adapterRegistry as never, runWorkflow, ledger }),
  };
}

describe('matchingEventSchedules', () => {
  it('selects an enabled event job that listens for this event', () => {
    const tasks = [
      { id: 'a', name: 'A', workflowId: 'w1', trigger: 'event', event: 'webhook.received', enabled: true },
    ] as TaskSchedule[];

    expect(matchingEventSchedules(tasks, 'webhook.received').map((task) => task.id)).toEqual(['a']);
  });

  it('ignores a paused job, another event, a cron job and a job with no target', () => {
    const tasks = [
      { id: 'paused', name: 'P', workflowId: 'w1', trigger: 'event', event: 'webhook.received', enabled: false },
      { id: 'other', name: 'O', workflowId: 'w1', trigger: 'event', event: 'runtime.offline', enabled: true },
      { id: 'cron', name: 'C', workflowId: 'w1', cron: '0 6 * * *', enabled: true },
      { id: 'targetless', name: 'T', trigger: 'event', event: 'webhook.received', enabled: true },
    ] as TaskSchedule[];

    // The targetless job could never run — the run route answers it with a 400 — so it is not
    // dispatched to.
    expect(matchingEventSchedules(tasks, 'webhook.received')).toEqual([]);
  });
});

describe('createJobEventDispatcher', () => {
  it('fires the jobs that listen for the event, and only those', async () => {
    const { instance, runWorkflow } = dispatcher();

    expect(await instance.dispatch({ type: 'webhook.received' })).toEqual(['evt-webhook']);
    await vi.waitFor(() => expect(runWorkflow).toHaveBeenCalledTimes(1));
  });

  it('does not fire anything for an event nobody listens for', async () => {
    const { instance, runWorkflow } = dispatcher();

    expect(await instance.dispatch({ type: 'agent.run.failed' })).toEqual([]);
    expect(runWorkflow).not.toHaveBeenCalled();
  });

  it('passes the event payload to the run as its input, beside the task id', async () => {
    const { instance, runWorkflow } = dispatcher();

    await instance.dispatch({ type: 'webhook.received', payload: { body: 'hello' } });

    await vi.waitFor(() =>
      expect(runWorkflow).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'w1' }),
        'task',
        expect.objectContaining({ taskId: 'evt-webhook', body: 'hello' }),
      ),
    );
  });

  it('drops a second dispatch inside the cooldown', async () => {
    const ledger = new JobEventLedger({ cooldownMs: 60_000 });
    const { instance, runWorkflow } = dispatcher(undefined, ledger);

    expect(await instance.dispatch({ type: 'webhook.received' })).toEqual(['evt-webhook']);
    // Dropped rather than queued: a job that reacts to failures firing twice in a second is not
    // more useful than firing once.
    expect(await instance.dispatch({ type: 'webhook.received' })).toEqual([]);
    await vi.waitFor(() => expect(runWorkflow).toHaveBeenCalledTimes(1));
  });

  it('refuses an event its own run caused', async () => {
    const { instance } = dispatcher();

    expect(await instance.dispatch({ type: 'webhook.received', origin: { jobId: 'evt-webhook', depth: 1 } })).toEqual(
      [],
    );
  });

  it('runs the job inside its origin context', async () => {
    const origins: unknown[] = [];
    const runWorkflow = vi.fn(async () => {
      // A run's own work emits events; `currentEventOrigin()` is how the emit site learns which job
      // caused it, so a nested event can be refused as self-caused.
      origins.push(currentEventOrigin());
      return run;
    });
    const { instance } = dispatcher(runWorkflow);

    await instance.dispatch({ type: 'webhook.received' });

    await vi.waitFor(() => expect(origins).toEqual([{ jobId: 'evt-webhook', depth: 1 }]));
  });

  it('keeps going when a job fails, and records the failure rather than throwing', async () => {
    const runWorkflow = vi.fn(async () => {
      throw new Error('executor exploded');
    });
    const { instance } = dispatcher(runWorkflow);

    // The caller is a workflow runner finishing or an HTTP request; neither should receive this.
    expect(await instance.dispatch({ type: 'webhook.received' })).toEqual(['evt-webhook']);
    await vi.waitFor(() => expect(runWorkflow).toHaveBeenCalled());
  });

  it('stamps the outcome on the job, so the card can show it', async () => {
    const { instance } = dispatcher();

    await instance.dispatch({ type: 'webhook.received' });

    await vi.waitFor(() => {
      const job = repos.taskScheduleRepository.list().find((entry) => entry.id === 'evt-webhook');
      expect(job?.lastStatus).toBe('completed');
      expect(job?.lastRunAt).toBe(run.completedAt);
    });
  });
});
