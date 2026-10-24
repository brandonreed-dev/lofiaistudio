import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkillRun } from '@lofiaistudio/shared';

/**
 * Retention is tested against an in-memory repository, like `agentRunRetention`: the
 * rules worth pinning are the boundary row, the unparseable clock, and that a prune with
 * nothing to do does not rewrite the collection.
 */

const mocks = vi.hoisted(() => ({
  runs: [] as SkillRun[],
  replace: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../repositories/index.js', () => ({
  skillRunRepository: {
    list: () => mocks.runs,
    replace: (items: SkillRun[]) => {
      mocks.runs = items;
      mocks.replace(items);
    },
  },
}));

vi.mock('../logger.js', () => ({
  createLogger: () => ({ info: mocks.info, warn: mocks.warn, error: vi.fn(), debug: vi.fn() }),
}));

const {
  DEFAULT_SKILL_RUN_RETENTION_DAYS,
  pruneSkillRuns,
  skillRunRetentionDays,
  splitSkillRunsByAge,
  startSkillRunRetention,
} = await import('./skillRunRetention.js');

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-10-24T12:00:00.000Z');

/** One row started `daysAgo` days before `NOW`. */
function run(id: string, daysAgo: number): SkillRun {
  return {
    id,
    skillId: 's1',
    skillName: 'domain.check',
    trigger: 'panel',
    status: 'completed',
    startedAt: new Date(NOW - daysAgo * DAY_MS).toISOString(),
  };
}

beforeEach(() => {
  mocks.runs = [];
  mocks.replace.mockReset();
  mocks.info.mockReset();
  mocks.warn.mockReset();
  delete process.env.SKILL_RUN_RETENTION_DAYS;
});

afterEach(() => {
  delete process.env.SKILL_RUN_RETENTION_DAYS;
  vi.useRealTimers();
});

describe('skillRunRetentionDays', () => {
  it('defaults to 90 days', () => {
    expect(skillRunRetentionDays()).toBe(DEFAULT_SKILL_RUN_RETENTION_DAYS);
    expect(DEFAULT_SKILL_RUN_RETENTION_DAYS).toBe(90);
  });

  it('ignores a missing or invalid override', () => {
    process.env.SKILL_RUN_RETENTION_DAYS = 'nope';
    expect(skillRunRetentionDays()).toBe(90);
    process.env.SKILL_RUN_RETENTION_DAYS = '0';
    expect(skillRunRetentionDays()).toBe(90);
    process.env.SKILL_RUN_RETENTION_DAYS = '-3';
    expect(skillRunRetentionDays()).toBe(90);
  });

  it('honours a valid override', () => {
    process.env.SKILL_RUN_RETENTION_DAYS = '30';
    expect(skillRunRetentionDays()).toBe(30);
  });

  it('floors a fractional override, so a window is never a partial day', () => {
    process.env.SKILL_RUN_RETENTION_DAYS = '30.9';
    expect(skillRunRetentionDays()).toBe(30);
  });
});

describe('splitSkillRunsByAge', () => {
  it('keeps the boundary row — "older than 90 days" means strictly older', () => {
    const cutoff = NOW - 90 * DAY_MS;
    const { kept, removed } = splitSkillRunsByAge([run('exact', 90), run('old', 91)], cutoff);

    expect(kept.map((row) => row.id)).toEqual(['exact']);
    expect(removed.map((row) => row.id)).toEqual(['old']);
  });

  it('keeps a row whose clock cannot be parsed', () => {
    // Deleting data because its timestamp is malformed is worse than retaining it.
    const broken: SkillRun = { ...run('broken', 400), startedAt: 'not a date' };
    const { kept, removed } = splitSkillRunsByAge([broken], NOW - 90 * DAY_MS);

    expect(kept.map((row) => row.id)).toEqual(['broken']);
    expect(removed).toEqual([]);
  });
});

describe('pruneSkillRuns', () => {
  it('drops the rows past the window and reports how many went', () => {
    mocks.runs = [run('fresh', 1), run('old', 120)];

    expect(pruneSkillRuns({ now: NOW })).toBe(1);
    expect(mocks.runs.map((row) => row.id)).toEqual(['fresh']);
  });

  it('does not rewrite the collection when nothing is old enough', () => {
    mocks.runs = [run('fresh', 1)];

    expect(pruneSkillRuns({ now: NOW })).toBe(0);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('honours an explicit retention window', () => {
    mocks.runs = [run('a', 10), run('b', 40)];

    expect(pruneSkillRuns({ retentionDays: 30, now: NOW })).toBe(1);
    expect(mocks.runs.map((row) => row.id)).toEqual(['a']);
  });
});

describe('startSkillRunRetention', () => {
  it('prunes at boot, again on the daily tick, and stops when asked', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.runs = [run('old', 100)];

    const stop = startSkillRunRetention();

    // The boot pass is why a long-lived install does not keep a year of rows until tomorrow.
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.runs).toEqual([]);
    // And it says what it did, so a prune is visible in the server log rather than silent.
    expect(mocks.info).toHaveBeenCalledWith(expect.stringContaining('Pruned 1 skill run(s)'));
    expect(mocks.info).toHaveBeenCalledWith(expect.stringContaining('older than 90 days'));

    mocks.runs = [run('later', 100)];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.replace).toHaveBeenCalledTimes(2);
    expect(mocks.runs).toEqual([]);

    stop();
    mocks.runs = [run('after-stop', 100)];
    vi.advanceTimersByTime(DAY_MS);
    // The interval is gone, so nothing runs after the server's shutdown path calls this.
    expect(mocks.replace).toHaveBeenCalledTimes(2);
  });

  it('stays quiet when a pass has nothing to prune', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.runs = [run('fresh', 1)];

    const stop = startSkillRunRetention();

    expect(mocks.replace).not.toHaveBeenCalled();
    // Nothing went, so there is nothing to report.
    expect(mocks.info).not.toHaveBeenCalled();
    stop();
  });

  it('reads the window from the environment on each pass', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    process.env.SKILL_RUN_RETENTION_DAYS = '7';
    mocks.runs = [run('ten-days', 10)];

    const stop = startSkillRunRetention();

    // Ten days is outside a seven-day window, so it goes — and the message names that window.
    expect(mocks.runs).toEqual([]);
    expect(mocks.info).toHaveBeenCalledWith(expect.stringContaining('older than 7 days'));
    stop();
  });

  it('survives a failing prune, and keeps the timer for tomorrow', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.runs = [run('old', 100)];
    mocks.replace.mockImplementationOnce(() => {
      throw new Error('store unavailable');
    });

    const stop = startSkillRunRetention();

    // A failed maintenance pass must not take the server down; it retries tomorrow.
    expect(mocks.warn).toHaveBeenCalledWith(expect.stringContaining('Skill run retention failed: store unavailable'));
    expect(mocks.info).not.toHaveBeenCalled();

    // The timer is still armed, and the next pass succeeds.
    mocks.runs = [run('old-again', 100)];
    vi.advanceTimersByTime(DAY_MS);
    expect(mocks.runs).toEqual([]);
    stop();
  });

  it('reports a failure that is not an Error as its string form', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.runs = [run('old', 100)];
    mocks.replace.mockImplementationOnce(() => {
      throw 'disk full';
    });

    const stop = startSkillRunRetention();

    expect(mocks.warn).toHaveBeenCalledWith(expect.stringContaining('Skill run retention failed: disk full'));
    stop();
  });
});
