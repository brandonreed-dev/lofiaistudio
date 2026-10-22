import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRun } from '@lofiaistudio/shared';

const mocks = vi.hoisted(() => ({
  runs: [] as AgentRun[],
  replace: vi.fn(),
  sweep: vi.fn(() => 0),
}));

vi.mock('../repositories/index.js', () => ({
  agentRunRepository: {
    list: () => mocks.runs,
    replace: (items: AgentRun[]) => {
      mocks.runs = items;
      mocks.replace(items);
    },
  },
}));

vi.mock('./agentRunRecorder.js', () => ({ sweepOrphanedRuns: mocks.sweep }));

vi.mock('../logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import {
  DEFAULT_AGENT_RUN_RETENTION_DAYS,
  agentRunRetentionDays,
  pruneAgentRuns,
  splitAgentRunsByAge,
  startAgentRunRetention,
} from './agentRunRetention.js';

const NOW = Date.parse('2026-06-01T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function run(id: string, startedAt: string): AgentRun {
  return { id, agentId: 'a1', label: 'x', trigger: 'chat', status: 'completed', modelId: 'm', startedAt };
}

beforeEach(() => {
  mocks.runs = [];
  mocks.replace.mockReset();
  mocks.sweep.mockReset();
  mocks.sweep.mockReturnValue(0);
  delete process.env.AGENT_RUN_RETENTION_DAYS;
});

afterEach(() => {
  delete process.env.AGENT_RUN_RETENTION_DAYS;
  vi.useRealTimers();
});

describe('splitAgentRunsByAge', () => {
  it('removes rows strictly older than the cutoff and keeps the boundary row', () => {
    const cutoff = NOW - 90 * DAY_MS;
    const runs = [
      run('old', new Date(cutoff - 1).toISOString()),
      run('boundary', new Date(cutoff).toISOString()),
      run('new', new Date(NOW).toISOString()),
    ];

    const { kept, removed } = splitAgentRunsByAge(runs, cutoff);

    expect(removed.map((entry) => entry.id)).toEqual(['old']);
    expect(kept.map((entry) => entry.id)).toEqual(['boundary', 'new']);
  });

  it('keeps a row whose timestamp cannot be parsed', () => {
    // A bad clock should not cost data; the next prune can still see the row.
    const { kept, removed } = splitAgentRunsByAge([run('broken', 'not-a-date')], NOW);

    expect(removed).toHaveLength(0);
    expect(kept.map((entry) => entry.id)).toEqual(['broken']);
  });
});

describe('pruneAgentRuns', () => {
  it('writes back only the rows inside the retention window', () => {
    mocks.runs = [
      run('old', new Date(NOW - 100 * DAY_MS).toISOString()),
      run('new', new Date(NOW - 2 * DAY_MS).toISOString()),
    ];

    expect(pruneAgentRuns({ now: NOW })).toBe(1);
    expect(mocks.replace).toHaveBeenCalledWith([expect.objectContaining({ id: 'new' })]);
    expect(mocks.runs.map((entry) => entry.id)).toEqual(['new']);
  });

  it('does not rewrite the collection when nothing is old enough', () => {
    mocks.runs = [run('new', new Date(NOW - DAY_MS).toISOString())];

    expect(pruneAgentRuns({ now: NOW })).toBe(0);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});

describe('agentRunRetentionDays', () => {
  it('defaults to 90 days', () => {
    expect(agentRunRetentionDays()).toBe(DEFAULT_AGENT_RUN_RETENTION_DAYS);
  });

  it('ignores a non-positive or unparseable override', () => {
    process.env.AGENT_RUN_RETENTION_DAYS = '0';
    expect(agentRunRetentionDays()).toBe(DEFAULT_AGENT_RUN_RETENTION_DAYS);

    process.env.AGENT_RUN_RETENTION_DAYS = 'forever';
    expect(agentRunRetentionDays()).toBe(DEFAULT_AGENT_RUN_RETENTION_DAYS);
  });

  it('reads a valid override', () => {
    process.env.AGENT_RUN_RETENTION_DAYS = '30';
    expect(agentRunRetentionDays()).toBe(30);
  });
});

describe('startAgentRunRetention', () => {
  it('sweeps and prunes at startup, again on the daily tick, and stops when asked', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.runs = [run('old', new Date(NOW - 100 * DAY_MS).toISOString())];

    const stop = startAgentRunRetention();
    expect(mocks.sweep).toHaveBeenCalledTimes(1);
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.runs).toEqual([]);

    mocks.runs = [run('later', new Date(NOW - 100 * DAY_MS).toISOString())];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.replace).toHaveBeenCalledTimes(2);
    expect(mocks.sweep).toHaveBeenCalledTimes(2);

    stop();
    mocks.runs = [run('after-stop', new Date(NOW - 100 * DAY_MS).toISOString())];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.replace).toHaveBeenCalledTimes(2);
  });

  it('survives a failing sweep', () => {
    mocks.sweep.mockImplementation(() => {
      throw new Error('store unavailable');
    });

    // A failed maintenance pass must not take the server down; it retries tomorrow.
    expect(() => startAgentRunRetention()()).not.toThrow();
  });
});
