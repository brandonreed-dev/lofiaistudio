import { describe, expect, it, vi } from 'vitest';
import type { RuntimeStatus } from '@lofiaistudio/shared';
import { createRuntimeWatchdog, RUNTIME_WATCHDOG_INTERVAL_MS, type RuntimeTransition } from './runtimeWatchdog.js';

/**
 * The runtime watchdog.
 *
 * The property worth testing is the *edge*: a runtime's health is a level that stays true for as
 * long as it lasts, and only the change is an event. A watchdog that emitted per pass would run a
 * job every thirty seconds for the whole of an outage.
 */

function status(type: string, connected: boolean): RuntimeStatus {
  return {
    type: type as never,
    connected,
    endpoint: `http://127.0.0.1/${type}`,
    models: connected ? ([{ id: 'm1' }] as never) : [],
  };
}

/** A watchdog whose `getStatuses` walks down a script, one entry per pass. */
function watchdog(passes: RuntimeStatus[][], onTransition?: (transition: RuntimeTransition) => void) {
  let pass = 0;
  const getStatuses = vi.fn(async () => passes[Math.min(pass++, passes.length - 1)]!);
  const emit = vi.fn(async () => []);
  return {
    emit,
    getStatuses,
    instance: createRuntimeWatchdog({ getStatuses, emit, ...(onTransition ? { onTransition } : {}) }),
  };
}

describe('createRuntimeWatchdog', () => {
  it('treats the first pass as a baseline rather than an outage', async () => {
    const { instance, emit } = watchdog([[status('ollama', false)]]);

    // Starting the server with a runtime down is not "the runtime went offline"; emitting it would
    // fire an offline job on every boot.
    expect(await instance.check()).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
  });

  it('emits once when a runtime goes offline, and not again while it stays down', async () => {
    const { instance, emit } = watchdog([
      [status('ollama', true)],
      [status('ollama', false)],
      [status('ollama', false)],
    ]);

    expect(await instance.check()).toEqual([]);
    expect(await instance.check()).toEqual(['runtime.offline']);
    expect(await instance.check()).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('emits when a runtime comes back', async () => {
    const { instance } = watchdog([[status('ollama', true)], [status('ollama', false)], [status('ollama', true)]]);

    await instance.check();
    await instance.check();
    expect(await instance.check()).toEqual(['runtime.online']);
  });

  it('carries the runtime and its endpoint in the payload', async () => {
    const { instance, emit } = watchdog([[status('comfyui', true)], [status('comfyui', false)]]);

    await instance.check();
    await instance.check();

    expect(emit).toHaveBeenCalledWith({
      type: 'runtime.offline',
      payload: { runtime: 'comfyui', endpoint: 'http://127.0.0.1/comfyui', modelCount: 0 },
    });
  });

  it('reports only the runtime that changed', async () => {
    const { instance, emit } = watchdog([
      [status('ollama', true), status('comfyui', true)],
      [status('ollama', true), status('comfyui', false)],
    ]);

    await instance.check();
    expect(await instance.check()).toEqual(['runtime.offline']);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('polls on an interval, and stops when told to', async () => {
    vi.useFakeTimers();
    try {
      const { instance, getStatuses } = watchdog([[status('ollama', true)]]);
      instance.start();
      instance.start(); // Idempotent: a second start must not double the polling.

      // Nothing on start — the first tick establishes the baseline, and a boot-time status read
      // would hit real runtimes before the server is listening.
      expect(getStatuses).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(RUNTIME_WATCHDOG_INTERVAL_MS);
      expect(getStatuses).toHaveBeenCalledTimes(1);

      instance.stop();
      await vi.advanceTimersByTimeAsync(RUNTIME_WATCHDOG_INTERVAL_MS * 3);
      expect(getStatuses).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('has an interval long enough to be a watchdog rather than a load', () => {
    expect(RUNTIME_WATCHDOG_INTERVAL_MS).toBe(30_000);
  });
});

/**
 * `onTransition` — the same edge as `emit`, recorded.
 *
 * The dispatcher answers "should a job run?"; this answers "what is this runtime's
 * history?", and the Servers panel needs the second whether or not any job listens. It is a
 * second listener rather than a fold into `emit` for that reason, and it must never be able
 * to stop the event a job is waiting for.
 */
describe('createRuntimeWatchdog onTransition', () => {
  it('reports the same edge, with the level it moved to', async () => {
    const seen: RuntimeTransition[] = [];
    const { instance } = watchdog(
      [[status('ollama', true)], [status('ollama', false)], [status('ollama', false)]],
      (transition) => seen.push(transition),
    );

    await instance.check();
    await instance.check();
    await instance.check();

    expect(seen).toEqual([{ runtime: 'ollama', connected: false, endpoint: 'http://127.0.0.1/ollama', modelCount: 0 }]);
  });

  it('contains a listener that throws, so the emit still happens', async () => {
    const { instance, emit } = watchdog([[status('ollama', true)], [status('ollama', false)]], () => {
      throw new Error('recorder is broken');
    });

    await instance.check();
    expect(await instance.check()).toEqual(['runtime.offline']);
    // The job event is the one a dispatcher is waiting on; the recorder's failure is not
    // allowed to skip it.
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
