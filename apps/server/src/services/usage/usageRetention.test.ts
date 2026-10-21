import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageEvent } from '@lofiaistudio/shared';

const mocks = vi.hoisted(() => ({
  events: [] as UsageEvent[],
  replace: vi.fn(),
}));

vi.mock('../repositories/index.js', () => ({
  usageEventRepository: {
    list: () => mocks.events,
    replace: (items: UsageEvent[]) => {
      mocks.events = items;
      mocks.replace(items);
    },
  },
}));

vi.mock('../logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import {
  DEFAULT_USAGE_RETENTION_DAYS,
  pruneUsageEvents,
  splitUsageEventsByAge,
  startUsageRetention,
  usageRetentionDays,
} from './usageRetention.js';

const NOW = Date.parse('2026-06-01T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function event(id: string, createdAt: string): UsageEvent {
  return { id, createdAt, modality: 'text', operation: 'chat', source: 'chat', status: 'completed' };
}

beforeEach(() => {
  mocks.events = [];
  mocks.replace.mockReset();
  delete process.env.USAGE_RETENTION_DAYS;
});

afterEach(() => {
  delete process.env.USAGE_RETENTION_DAYS;
  vi.useRealTimers();
});

describe('splitUsageEventsByAge', () => {
  it('removes rows strictly older than the cutoff and keeps the boundary row', () => {
    const cutoff = NOW - 180 * DAY_MS;
    const events = [
      event('old', new Date(cutoff - 1).toISOString()),
      event('boundary', new Date(cutoff).toISOString()),
      event('new', new Date(NOW).toISOString()),
    ];

    const { kept, removed } = splitUsageEventsByAge(events, cutoff);

    expect(removed.map((e) => e.id)).toEqual(['old']);
    expect(kept.map((e) => e.id)).toEqual(['boundary', 'new']);
  });

  it('keeps a row whose timestamp cannot be parsed', () => {
    // A bad clock should not cost data; the next prune can still see the row.
    const { kept, removed } = splitUsageEventsByAge([event('broken', 'not-a-date')], NOW);

    expect(removed).toHaveLength(0);
    expect(kept.map((e) => e.id)).toEqual(['broken']);
  });
});

describe('pruneUsageEvents', () => {
  it('writes back only the rows inside the retention window', () => {
    mocks.events = [
      event('old', new Date(NOW - 200 * DAY_MS).toISOString()),
      event('new', new Date(NOW - 2 * DAY_MS).toISOString()),
    ];

    expect(pruneUsageEvents({ now: NOW })).toBe(1);
    expect(mocks.replace).toHaveBeenCalledWith([expect.objectContaining({ id: 'new' })]);
    expect(mocks.events.map((e) => e.id)).toEqual(['new']);
  });

  it('does not rewrite the collection when nothing is old enough', () => {
    mocks.events = [event('new', new Date(NOW - DAY_MS).toISOString())];

    expect(pruneUsageEvents({ now: NOW })).toBe(0);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('honours an explicit retention window', () => {
    mocks.events = [event('ten-days', new Date(NOW - 10 * DAY_MS).toISOString())];

    expect(pruneUsageEvents({ retentionDays: 7, now: NOW })).toBe(1);
    expect(mocks.events).toEqual([]);
  });
});

describe('usageRetentionDays', () => {
  it('defaults to 180 days', () => {
    expect(usageRetentionDays()).toBe(DEFAULT_USAGE_RETENTION_DAYS);
  });

  it('ignores a non-positive or unparseable override', () => {
    process.env.USAGE_RETENTION_DAYS = '0';
    expect(usageRetentionDays()).toBe(DEFAULT_USAGE_RETENTION_DAYS);

    process.env.USAGE_RETENTION_DAYS = 'forever';
    expect(usageRetentionDays()).toBe(DEFAULT_USAGE_RETENTION_DAYS);
  });

  it('reads a valid override', () => {
    process.env.USAGE_RETENTION_DAYS = '30';
    expect(usageRetentionDays()).toBe(30);
  });
});

describe('startUsageRetention', () => {
  it('prunes at startup, again on the daily tick, and stops when asked', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.events = [event('old', new Date(NOW - 200 * DAY_MS).toISOString())];

    const stop = startUsageRetention();
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.events).toEqual([]);

    mocks.events = [event('later', new Date(NOW - 200 * DAY_MS).toISOString())];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.replace).toHaveBeenCalledTimes(2);

    stop();
    mocks.events = [event('after-stop', new Date(NOW - 200 * DAY_MS).toISOString())];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.replace).toHaveBeenCalledTimes(2);
  });
});
