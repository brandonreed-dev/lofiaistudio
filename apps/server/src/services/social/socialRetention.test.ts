import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';

/**
 * Retention for the two collections a sync pass grows.
 *
 * The three rules here are the same three the usage and agent-run prunes keep, and each one is a way
 * a prune can eat data it should not — so each gets a case.
 */
let retention: typeof import('./socialRetention.js');
let repo: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-social-retention-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  retention = await import('./socialRetention.js');
  repo = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

beforeEach(() => {
  repo.socialInboundRepository.replace([]);
  repo.socialMetricsRepository.replace([]);
});

describe('splitByAge', () => {
  const cutoff = Date.parse('2026-07-01T00:00:00.000Z');

  it('drops what is strictly older, and keeps the boundary row', () => {
    const { keep, drop } = retention.splitByAge(
      [
        { id: 'old', at: '2026-06-30T23:59:59.000Z' },
        { id: 'boundary', at: '2026-07-01T00:00:00.000Z' },
        { id: 'new', at: '2026-10-01T00:00:00.000Z' },
      ],
      (item) => item.at,
      cutoff,
    );

    // "Older than N days" means strictly older: a row exactly at the cutoff survives.
    expect(drop.map((item) => item.id)).toEqual(['old']);
    expect(keep.map((item) => item.id)).toEqual(['boundary', 'new']);
  });

  it('keeps a row whose clock cannot be read, and one with no clock at all', () => {
    const { keep, drop } = retention.splitByAge(
      [
        { id: 'broken', at: 'not-a-date' },
        { id: 'missing', at: undefined },
      ],
      (item) => item.at,
      cutoff,
    );

    // An unreadable timestamp is not evidence of age.
    expect(drop).toHaveLength(0);
    expect(keep).toHaveLength(2);
  });
});

describe('pruneSocialHistory', () => {
  it('prunes the feed at ninety days and the snapshots at a hundred and eighty', () => {
    const now = new Date('2026-10-29T12:00:00.000Z');
    repo.socialInboundRepository.replace([
      {
        id: 'new',
        accountId: 'a',
        platformMessageId: 'm1',
        kind: 'reply',
        author: 'x',
        body: 'b',
        receivedAt: '2026-10-01T00:00:00.000Z',
        read: false,
      },
      {
        id: 'old',
        accountId: 'a',
        platformMessageId: 'm2',
        kind: 'reply',
        author: 'x',
        body: 'b',
        receivedAt: '2026-05-01T00:00:00.000Z',
        read: false,
      },
    ]);
    repo.socialMetricsRepository.replace([
      // 120 days old: inside the 180-day snapshot window even though it is outside the feed's.
      { id: 's1', accountId: 'a', capturedAt: '2026-07-01T00:00:00.000Z', followers: 10 },
      { id: 's2', accountId: 'a', capturedAt: '2026-01-01T00:00:00.000Z', followers: 5 },
    ]);

    const pruned = retention.pruneSocialHistory(now);

    expect(pruned).toEqual({ inbound: 1, snapshots: 1 });
    expect(repo.socialInboundRepository.list().map((item) => item.id)).toEqual(['new']);
    // The two windows really are different, which is why they are separate constants.
    expect(repo.socialMetricsRepository.list().map((item) => item.id)).toEqual(['s1']);
  });

  it('does not rewrite a collection when nothing is old enough', () => {
    const now = new Date('2026-10-29T12:00:00.000Z');
    repo.socialInboundRepository.replace([
      {
        id: 'new',
        accountId: 'a',
        platformMessageId: 'm1',
        kind: 'reply',
        author: 'x',
        body: 'b',
        receivedAt: '2026-10-20T00:00:00.000Z',
        read: false,
      },
    ]);

    expect(retention.pruneSocialHistory(now)).toEqual({ inbound: 0, snapshots: 0 });
    expect(repo.socialInboundRepository.list()).toHaveLength(1);
  });
});

describe('startSocialRetention', () => {
  it('prunes at boot, then on a timer it can be stopped', () => {
    vi.useFakeTimers();
    try {
      // A snapshot far outside both windows, so the boot sweep has something real to drop.
      repo.socialMetricsRepository.replace([
        { id: 'ancient', accountId: 'a', capturedAt: '2020-01-01T00:00:00.000Z', followers: 1 },
      ]);

      const stop = retention.startSocialRetention();
      // The boot sweep is part of starting, not part of the first interval.
      expect(repo.socialMetricsRepository.list()).toEqual([]);

      repo.socialMetricsRepository.replace([
        { id: 'ancient2', accountId: 'a', capturedAt: '2020-01-01T00:00:00.000Z', followers: 1 },
      ]);
      // A day on, the timer sweeps again.
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
      expect(repo.socialMetricsRepository.list()).toEqual([]);

      stop();
      repo.socialMetricsRepository.replace([
        { id: 'ancient3', accountId: 'a', capturedAt: '2020-01-01T00:00:00.000Z', followers: 1 },
      ]);
      vi.advanceTimersByTime(48 * 60 * 60 * 1000);
      // After teardown nothing runs again — the sweep is a background task, not a leak.
      expect(repo.socialMetricsRepository.list()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
