import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';

/**
 * Tests for the task-scheduler tick.
 *
 * It was at **0%**: `dueSchedules` (which jobs are due) is unit-tested on its own, and
 * what nothing covered was the tick that acts on it — advancing `nextRunAt`, calling the
 * run endpoint on itself, disabling a schedule the parser rejects, and surviving a
 * failed call. Fake timers drive it, so the 60-second interval is exercised without
 * waiting a minute.
 */
let startTaskScheduler: typeof import('./index.js').startTaskScheduler;
let repos: typeof import('../services/repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-scheduler-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  process.env.LOFIAI_API_SELF_ORIGIN = 'http://self.test';
  ({ startTaskScheduler } = await import('./index.js'));
  repos = await import('../services/repositories/index.js');
});

afterAll(async () => {
  delete process.env.LOFIAI_API_SELF_ORIGIN;
  await cleanupIsolatedStore(root);
});

/** A due schedule: enabled, a cron trigger, names a workflow, and its time has passed. */
function dueTask(overrides: Record<string, unknown> = {}) {
  return {
    id: 'task-1',
    name: 'Nightly render',
    workflowId: 'wf-1',
    cron: '0 3 * * *',
    enabled: true,
    trigger: 'schedule',
    nextRunAt: new Date(Date.now() - 60_000).toISOString(),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A fetch stub that records every call and always answers 200. */
function installFetch() {
  const fetchMock = vi.fn(async () => ({ ok: true, status: 200, statusText: 'OK', json: async () => ({}) }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  repos.taskScheduleRepository.replace([]);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('startTaskScheduler', () => {
  it('fires a due job against its own run endpoint and advances its next run', async () => {
    const fetchMock = installFetch();
    repos.taskScheduleRepository.add(dueTask() as never);

    const stop = startTaskScheduler(4321);
    await vi.advanceTimersByTimeAsync(0);

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://self.test/api/taskSchedules/task-1/run');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ input: { scheduled: true } });

    // The stored next run is rewritten from the expression, so the same job does not fire
    // again on the next tick.
    const stored = repos.taskScheduleRepository.list()[0];
    expect(Date.parse(String(stored?.nextRunAt))).toBeGreaterThan(Date.now());

    stop();
  });

  it('ticks every sixty seconds', async () => {
    const fetchMock = installFetch();
    repos.taskScheduleRepository.add(dueTask() as never);

    const stop = startTaskScheduler(4321);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The job was advanced past now, so the next tick has nothing due — but the interval
    // still runs.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    stop();
  });

  it('disables a schedule the parser rejects instead of firing it every tick', async () => {
    // A stored expression that cannot be read leaves a job that can never fire; leaving it
    // due would run it once a minute for ever.
    const fetchMock = installFetch();
    repos.taskScheduleRepository.add(dueTask({ cron: 'not a cron at all' }) as never);

    const stop = startTaskScheduler(4321);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(repos.taskScheduleRepository.list()[0]?.enabled).toBe(false);

    stop();
  });

  it('keeps ticking after a failed call', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('ECONNREFUSED')));
    vi.stubGlobal('fetch', fetchMock);
    repos.taskScheduleRepository.add(dueTask() as never);

    const stop = startTaskScheduler(4321);
    // The rejection is caught inside the tick, so nothing escapes into the timer.
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The interval is still alive: a second due job fires on the next tick.
    repos.taskScheduleRepository.replace([dueTask({ id: 'task-2' }) as never]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    stop();
  });

  it('stops on the returned function', async () => {
    const fetchMock = installFetch();
    repos.taskScheduleRepository.add(dueTask() as never);

    const stop = startTaskScheduler(4321);
    await vi.advanceTimersByTimeAsync(0);
    stop();

    repos.taskScheduleRepository.replace([dueTask({ id: 'task-2' }) as never]);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fires nothing when no job is due', async () => {
    const fetchMock = installFetch();
    repos.taskScheduleRepository.add(dueTask({ nextRunAt: new Date(Date.now() + 3_600_000).toISOString() }) as never);

    const stop = startTaskScheduler(4321);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).not.toHaveBeenCalled();

    stop();
  });
});
