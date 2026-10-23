import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Router } from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Workflow } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * The job-event subsystem, end to end.
 *
 * The pieces are tested apart — the ledger's guards, the dispatcher's matching, the runner's emit —
 * and this is the one place they are tested *together*: a real workflow run fails, the real
 * `runWorkflow` emits, the real dispatcher runs a real job, and the job's own failure is refused
 * rather than looping.
 *
 * The failure is produced without an adapter: a workflow row the runner cannot walk (no `nodes`)
 * throws where `topologicalSort` reads it, which is the same `catch` a genuine runtime error reaches.
 */

let createWorkflowServices: typeof import('../../routes/api/workflowRunner.js').createWorkflowServices;
let createApiRouteHelpers: typeof import('../../routes/api/context.js').createApiRouteHelpers;
let createJobEventDispatcher: typeof import('./jobEventDispatcher.js').createJobEventDispatcher;
let jobEvents: typeof import('./jobEvents.js');
let repos: typeof import('../repositories/index.js');
let root: string;

/** A row the runner cannot walk, so its `catch` is reached with nothing else involved. */
const brokenWorkflow = {
  id: 'wf-broken',
  name: 'Broken',
  project: '',
  description: '',
  edges: [],
} as unknown as Workflow;

/** A workflow that completes: one note node, which needs no runtime. */
const notifyWorkflow = {
  id: 'wf-notify',
  name: 'Notify',
  project: '',
  description: '',
  edges: [],
  nodes: [{ id: 'n1', type: 'output.note', config: { note: 'notified' }, position: { x: 0, y: 0 } }],
} as unknown as Workflow;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-job-wiring-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createWorkflowServices } = await import('../../routes/api/workflowRunner.js'));
  ({ createApiRouteHelpers } = await import('../../routes/api/context.js'));
  ({ createJobEventDispatcher } = await import('./jobEventDispatcher.js'));
  jobEvents = await import('./jobEvents.js');
  repos = await import('../repositories/index.js');

  repos.workflowRepository.add(brokenWorkflow);
  repos.workflowRepository.add(notifyWorkflow);
});

afterAll(async () => {
  jobEvents.resetJobEvents();
  await cleanupIsolatedStore(root);
});

/**
 * The wiring `createApiRouter` performs, minus the adapters these workflows never reach.
 *
 * `emitJobEvent` is the late-bound seam the runner is handed, so an emit inside a run reaches
 * whichever dispatcher is installed — which is what makes a nested dispatch possible at all.
 */
function wire() {
  const helpers = createApiRouteHelpers(Router());
  const services = createWorkflowServices(
    { get: () => undefined } as never,
    { now: helpers.now, addActivity: helpers.addActivity, emit: jobEvents.emitJobEvent },
    { get: () => undefined } as never,
  );
  jobEvents.installJobEvents(
    createJobEventDispatcher({
      adapterRegistry: { get: () => undefined } as never,
      runWorkflow: services.runWorkflow,
    }),
  );
  return services;
}

/** A job row, with the defaults every test would otherwise repeat. */
function addJob(job: { id: string; name: string; workflowId: string }) {
  repos.taskScheduleRepository.add({
    ...job,
    trigger: 'event',
    event: 'workflow.run.failed',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
}

function runsOf(workflowId: string) {
  return repos.workflowRunRepository.list().filter((run) => run.workflowId === workflowId);
}

describe('the job-event subsystem, end to end', () => {
  it('runs the job that listens for a failed workflow run', async () => {
    addJob({ id: 'on-failure', name: 'Notify on failure', workflowId: 'wf-notify' });
    const services = wire();

    const failed = await services.runWorkflow(brokenWorkflow, 'manual');
    expect(failed.status).toBe('failed');

    // Fire-and-forget: the run that failed is not held open by the job it started.
    await vi.waitFor(() => expect(runsOf('wf-notify')).toHaveLength(1));

    // The job's own run is an ordinary run — `task` trigger, same as a cron job's — and it carries
    // the event's payload as its input, which is what a downstream node reads.
    const jobRun = runsOf('wf-notify')[0]!;
    expect(jobRun.trigger).toBe('task');
    expect(jobRun.input).toMatchObject({ taskId: 'on-failure', workflowId: 'wf-broken' });
    expect(jobRun.status).toBe('completed');

    // And the job row is stamped, so the panel's card shows the outcome.
    await vi.waitFor(() =>
      expect(repos.taskScheduleRepository.list().find((entry) => entry.id === 'on-failure')?.lastStatus).toBe(
        'completed',
      ),
    );
  });

  it('does not loop when the job that reacts to a failure has a failing target', async () => {
    addJob({ id: 'self-failing', name: 'React to any failure', workflowId: 'wf-broken' });
    const services = wire();
    // The store is per file, so this test's runs sit beside the previous test's.
    const before = runsOf('wf-broken').length;

    await services.runWorkflow(brokenWorkflow, 'manual');

    // The job's own target fails, which emits the very event the job listens for. Without the
    // ledger's self-trigger guard this is an unbounded loop; with it, one run and a skip.
    await vi.waitFor(() => expect(runsOf('wf-broken').length).toBeGreaterThanOrEqual(before + 2));
    await new Promise((resolve) => setTimeout(resolve, 100));

    // The manual run, plus the one the job started. A loop would keep climbing, not settle.
    expect(runsOf('wf-broken')).toHaveLength(before + 2);
  });

  it('is a no-op when no dispatcher is installed', async () => {
    // The state a unit test that imports an emit site is in.
    jobEvents.resetJobEvents();

    expect(await jobEvents.emitJobEvent({ type: 'workflow.run.failed' })).toEqual([]);
  });
});
