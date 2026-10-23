import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeEvent } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Retention for the recorded runtime transitions.
 *
 * `runtimeEvents` is append-only, so the prune is what keeps it bounded — and the two rules
 * it keeps are the ones every retention path in this repo keeps: the boundary row survives
 * ("older than 30 days" means strictly older), and a row whose clock cannot be parsed is
 * kept rather than deleted.
 */
let retention: typeof import('./runtimeEventRetention.js');
let repositories: typeof import('../repositories/index.js');
let root: string;

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-10-23T12:00:00.000Z');

function event(at: string, service: RuntimeEvent['service'] = 'ollama'): RuntimeEvent {
  return { id: `evt-${at}`, service, type: 'started', at, source: 'supervisor' };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-runtime-retention-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;

  const { initializeDatabase } = await import('../../db/index.js');
  initializeDatabase();
  retention = await import('./runtimeEventRetention.js');
  repositories = await import('../repositories/index.js');
});

afterAll(async () => {
  delete process.env.RUNTIME_EVENT_RETENTION_DAYS;
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repositories.runtimeEventRepository.replace([]);
});

describe('splitRuntimeEventsByAge', () => {
  it('keeps the boundary row and drops what is strictly older', () => {
    const cutoff = NOW - 30 * DAY_MS;
    const { kept, removed } = retention.splitRuntimeEventsByAge(
      [
        event(new Date(cutoff).toISOString()),
        event(new Date(cutoff - 1).toISOString()),
        event(new Date(NOW).toISOString()),
      ],
      cutoff,
    );

    expect(kept.map((row) => row.at)).toEqual([new Date(cutoff).toISOString(), new Date(NOW).toISOString()]);
    expect(removed).toHaveLength(1);
  });

  it('keeps a row whose timestamp cannot be parsed', () => {
    const { kept, removed } = retention.splitRuntimeEventsByAge([event('not a date')], NOW);

    expect(kept).toHaveLength(1);
    expect(removed).toHaveLength(0);
  });
});

describe('runtimeEventRetentionDays', () => {
  it('reads the environment, and falls back on anything invalid', () => {
    expect(retention.runtimeEventRetentionDays()).toBe(retention.DEFAULT_RUNTIME_EVENT_RETENTION_DAYS);

    process.env.RUNTIME_EVENT_RETENTION_DAYS = '7';
    expect(retention.runtimeEventRetentionDays()).toBe(7);

    process.env.RUNTIME_EVENT_RETENTION_DAYS = '0';
    expect(retention.runtimeEventRetentionDays()).toBe(retention.DEFAULT_RUNTIME_EVENT_RETENTION_DAYS);

    delete process.env.RUNTIME_EVENT_RETENTION_DAYS;
  });
});

describe('pruneRuntimeEvents', () => {
  it('drops what is past the window and leaves the rest alone', () => {
    repositories.runtimeEventRepository.replace([
      event(new Date(NOW - 40 * DAY_MS).toISOString()),
      event(new Date(NOW - 2 * DAY_MS).toISOString()),
    ]);

    expect(retention.pruneRuntimeEvents({ retentionDays: 30, now: NOW })).toBe(1);
    expect(repositories.runtimeEventRepository.list().map((row) => row.at)).toEqual([
      new Date(NOW - 2 * DAY_MS).toISOString(),
    ]);
  });

  it('is a no-op when nothing is old enough', () => {
    repositories.runtimeEventRepository.replace([event(new Date(NOW).toISOString())]);

    expect(retention.pruneRuntimeEvents({ retentionDays: 30, now: NOW })).toBe(0);
    expect(repositories.runtimeEventRepository.list()).toHaveLength(1);
  });
});

describe('startRuntimeEventRetention', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('prunes at boot and once a day, and stops on request', () => {
    vi.useFakeTimers();
    repositories.runtimeEventRepository.replace([event(new Date(Date.now() - 40 * DAY_MS).toISOString())]);

    const stop = retention.startRuntimeEventRetention();
    expect(repositories.runtimeEventRepository.list()).toHaveLength(0);

    repositories.runtimeEventRepository.replace([event(new Date(Date.now() - 40 * DAY_MS).toISOString())]);
    vi.advanceTimersByTime(DAY_MS);
    expect(repositories.runtimeEventRepository.list()).toHaveLength(0);

    stop();
    repositories.runtimeEventRepository.replace([event(new Date(Date.now() - 40 * DAY_MS).toISOString())]);
    vi.advanceTimersByTime(DAY_MS);
    // The timer is gone, so the row stays.
    expect(repositories.runtimeEventRepository.list()).toHaveLength(1);
  });
});
