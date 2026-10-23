import { describe, expect, it } from 'vitest';
import type { TaskScheduleTrigger } from '@lofiaistudio/shared';
import { TASK_SCHEDULE_TRIGGERS } from '@lofiaistudio/shared';
import {
  JOB_FREQUENCIES,
  JOB_KPI_CARDS,
  JOB_RUN_DOTS,
  JOB_RUN_WINDOW_DAYS,
  JOB_STATUSES,
  JOB_STATUS_META,
  JOB_TABS,
  JOB_TIMELINE_HOURS,
  JOB_TIMELINE_MAX_RUNS_PER_JOB,
  JOB_TRIGGER_LABELS,
  jobRateTone,
} from './jobCatalog';

/**
 * The panel's presentation tables.
 *
 * The point of these tests is **drift**. `JOB_STATUS_META` is a `Record<JobStatus, …>`, so
 * the compiler already refuses a missing status — these pin the *order* the filters and the
 * docs rely on, and that a tab's id is exactly the trigger it lists (which is what makes
 * `jobTabCounts` type-safe).
 */

describe('JOB_STATUSES and JOB_STATUS_META', () => {
  it('lists every status in the order the History filter shows them', () => {
    expect(JOB_STATUSES).toEqual(['pending', 'running', 'completed', 'failed', 'cancelled']);
  });

  it('gives each status a label and a known tone', () => {
    const tones = ['ok', 'warn', 'er', 'muted', 'accent'];
    for (const status of JOB_STATUSES) {
      expect(JOB_STATUS_META[status].label).not.toBe('');
      expect(tones).toContain(JOB_STATUS_META[status].tone);
    }
  });

  it('picks the tone each status means', () => {
    expect(JOB_STATUS_META.completed.tone).toBe('ok');
    expect(JOB_STATUS_META.failed.tone).toBe('er');
    expect(JOB_STATUS_META.cancelled.tone).toBe('warn');
    expect(JOB_STATUS_META.running.tone).toBe('accent');
    expect(JOB_STATUS_META.pending.tone).toBe('muted');
  });
});

describe('JOB_TABS', () => {
  it('lists the three triggers in order, then History', () => {
    expect(JOB_TABS.map((tab) => tab.id)).toEqual(['schedule', 'event', 'manual', 'history']);
  });

  it('gives every tab but History a trigger, and History none', () => {
    for (const tab of JOB_TABS) {
      if (tab.id === 'history') expect(tab.trigger).toBeNull();
      else expect(tab.trigger).toBe(tab.id);
    }
  });

  it('covers every trigger in the shared union, in the shared order', () => {
    const tabTriggers = JOB_TABS.map((tab) => tab.trigger).filter((trigger): trigger is TaskScheduleTrigger =>
      Boolean(trigger),
    );
    expect(tabTriggers).toEqual([...TASK_SCHEDULE_TRIGGERS]);
  });
});

describe('JOB_TRIGGER_LABELS', () => {
  it('names all three triggers', () => {
    expect(Object.keys(JOB_TRIGGER_LABELS).sort()).toEqual(['event', 'manual', 'schedule']);
  });
});

describe('JOB_FREQUENCIES', () => {
  it('offers the six shapes the builder composes', () => {
    expect(JOB_FREQUENCIES.map((frequency) => frequency.id)).toEqual([
      'minutes',
      'hours',
      'daily',
      'weekly',
      'monthly',
      'custom',
    ]);
  });
});

describe('JOB_KPI_CARDS', () => {
  it('lists the six figures in the order the row renders them', () => {
    expect(JOB_KPI_CARDS.map((card) => card.id)).toEqual(['active', 'runs', 'success', 'duration', 'next', 'failed']);
  });

  it('gives each card a label and a data colour', () => {
    for (const card of JOB_KPI_CARDS) {
      expect(card.label).not.toBe('');
      expect(card.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('jobRateTone', () => {
  it('grades a rate, and treats "nothing finished" as neither good nor bad', () => {
    expect(jobRateTone(100)).toBe('ok');
    expect(jobRateTone(97)).toBe('ok');
    expect(jobRateTone(96.9)).toBe('warn');
    expect(jobRateTone(90)).toBe('warn');
    expect(jobRateTone(89.9)).toBe('er');
    expect(jobRateTone(0)).toBe('er');
    // `null` is "no run finished", which must not read as "all of them failed".
    expect(jobRateTone(null)).toBe('muted');
  });
});

describe('the window constants', () => {
  it('covers a week of runs and a day of upcoming ones', () => {
    expect(JOB_RUN_WINDOW_DAYS).toBe(7);
    expect(JOB_RUN_DOTS).toBe(14);
    expect(JOB_TIMELINE_HOURS).toBe(24);
  });

  it('caps a timeline lane below a minute-by-minute day', () => {
    // 1,440 runs in a day; the lane draws a capped band and flags itself as truncated.
    expect(JOB_TIMELINE_MAX_RUNS_PER_JOB).toBeLessThan(1440);
    expect(JOB_TIMELINE_MAX_RUNS_PER_JOB).toBeGreaterThan(JOB_TIMELINE_HOURS);
  });
});
