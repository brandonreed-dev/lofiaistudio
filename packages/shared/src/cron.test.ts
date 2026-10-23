import { describe, expect, it } from 'vitest';
import {
  computeNextRunAt,
  CRON_FIELD_LIMITS,
  CRON_FIELDS,
  CronExpressionError,
  describeCron,
  isValidCron,
  nextRuns,
  parseCron,
} from './cron.js';

/**
 * The shared cron rule.
 *
 * The parsing itself is `cron-parser`; what is pinned here is the contract the Studio
 * exposes on top of it — including the two places it deliberately differs from the
 * hand-rolled parser it replaced — and `describeCron`, which is the one piece of this
 * module that is *our* logic rather than a wrapper.
 *
 * Local-time constructors keep the expectations timezone-independent, so the suite does
 * not depend on where it runs.
 */

/** Local-time constructor so expectations are timezone-independent. */
const at = (year: number, month: number, day: number, hour: number, minute: number) =>
  new Date(year, month, day, hour, minute, 0, 0);

describe('computeNextRunAt', () => {
  describe('semantics the hand-rolled parser got wrong', () => {
    it('honours day-of-month', () => {
      // Used to fire daily, because only minute and hour were read.
      expect(computeNextRunAt('0 6 1 * *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 1, 1, 6, 0).toISOString());
    });

    it('honours day-of-week, named and numeric', () => {
      // 2026-01-05 is a Monday.
      expect(computeNextRunAt('0 6 * * MON', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
      expect(computeNextRunAt('0 6 * * 1', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
      // Friday of the same week.
      expect(computeNextRunAt('0 6 * * FRI', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 9, 6, 0).toISOString());
    });

    it('honours the month field', () => {
      expect(computeNextRunAt('0 6 * 12 *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 11, 1, 6, 0).toISOString());
    });

    it('honours a step in a field other than minutes', () => {
      // `0 */2 * * *` used to fall back to "+30 minutes".
      expect(computeNextRunAt('0 */2 * * *', at(2026, 0, 5, 10, 7))).toBe(at(2026, 0, 5, 12, 0).toISOString());
    });

    it('aligns an interval to the clock instead of drifting', () => {
      // `*/30` used to mean "30 minutes from now", so runs drifted: 10:07 → 10:37 → 11:07.
      expect(computeNextRunAt('*/30 * * * *', at(2026, 0, 5, 10, 7))).toBe(at(2026, 0, 5, 10, 30).toISOString());
      expect(computeNextRunAt('*/30 * * * *', at(2026, 0, 5, 10, 30))).toBe(at(2026, 0, 5, 11, 0).toISOString());
    });
  });

  describe('preserved behavior', () => {
    it('returns the next matching wall-clock time for M H * * *', () => {
      // Before today's 06:00 -> today.
      expect(computeNextRunAt('0 6 * * *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
      // After today's 06:00 -> tomorrow.
      expect(computeNextRunAt('0 6 * * *', at(2026, 0, 5, 7, 30))).toBe(at(2026, 0, 6, 6, 0).toISOString());
      // A non-zero minute is honored.
      expect(computeNextRunAt('15 6 * * *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 15).toISOString());
    });

    it('rolls to the next day when the target equals the reference instant', () => {
      expect(computeNextRunAt('0 6 * * *', at(2026, 0, 5, 6, 0))).toBe(at(2026, 0, 6, 6, 0).toISOString());
    });

    it('tolerates surrounding whitespace', () => {
      expect(computeNextRunAt('  0 6 * * *  ', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
    });
  });

  describe('unsupported expressions throw instead of guessing', () => {
    it('rejects a field count other than five', () => {
      expect(() => computeNextRunAt('0 6 * *', at(2026, 0, 5, 5, 0))).toThrow(/expected 5 fields .*got 4/);
      expect(() => computeNextRunAt('0 0 6 * * *', at(2026, 0, 5, 5, 0))).toThrow(/got 6/);
      expect(() => computeNextRunAt('', at(2026, 0, 5, 5, 0))).toThrow(/empty/);
    });

    it('rejects aliases that the library would accept', () => {
      // `@daily` works in cron-parser, but the Studio stores 5-field expressions and
      // accepting both spellings would change when an existing schedule fires.
      expect(() => computeNextRunAt('@daily', at(2026, 0, 5, 5, 0))).toThrow(CronExpressionError);
    });

    it('rejects out-of-range and malformed fields', () => {
      expect(() => computeNextRunAt('61 * * * *', at(2026, 0, 5, 5, 0))).toThrow(/0-59/);
      expect(() => computeNextRunAt('*/0 * * * *', at(2026, 0, 5, 5, 0))).toThrow(CronExpressionError);
      expect(() => computeNextRunAt('*/x * * * *', at(2026, 0, 5, 5, 0))).toThrow(/Invalid characters/);
    });

    it('names the expression it rejected', () => {
      expect(() => computeNextRunAt('nope', at(2026, 0, 5, 5, 0))).toThrow(/Unsupported cron expression "nope"/);
    });
  });
});

describe('isValidCron', () => {
  it('accepts what the scheduler can run and rejects the rest', () => {
    expect(isValidCron('*/15 * * * *')).toBe(true);
    expect(isValidCron('0 6 1 * *')).toBe(true);
    expect(isValidCron('@daily')).toBe(false);
    expect(isValidCron('0 6 * *')).toBe(false);
    expect(isValidCron('')).toBe(false);
  });

  it('accepts a step beyond the field maximum, so the builder must cap its own input', () => {
    // cron-parser does *not* refuse a 240-minute step, and what it produces is not
    // "every 240 minutes". The Jobs builder therefore clamps to
    // `CRON_FIELD_LIMITS.minute.max` rather than relying on the parser to reject it —
    // which is the rule the design mock had to encode by hand as `cronOK`.
    expect(isValidCron('*/59 * * * *')).toBe(true);
    expect(isValidCron('*/240 * * * *')).toBe(true);
  });
});

describe('parseCron', () => {
  it('hands back an iterator the caller can step', () => {
    const schedule = parseCron('0 6 * * *', at(2026, 0, 5, 5, 0));
    expect(schedule.next().toDate().toISOString()).toBe(at(2026, 0, 5, 6, 0).toISOString());
    expect(schedule.next().toDate().toISOString()).toBe(at(2026, 0, 6, 6, 0).toISOString());
  });
});

describe('nextRuns', () => {
  it('lists the next N runs in order', () => {
    expect(nextRuns('0 6 * * *', 3, at(2026, 0, 5, 5, 0))).toEqual([
      at(2026, 0, 5, 6, 0).toISOString(),
      at(2026, 0, 6, 6, 0).toISOString(),
      at(2026, 0, 7, 6, 0).toISOString(),
    ]);
  });

  it('steps forward one interval at a time', () => {
    expect(nextRuns('*/30 * * * *', 3, at(2026, 0, 5, 10, 7))).toEqual([
      at(2026, 0, 5, 10, 30).toISOString(),
      at(2026, 0, 5, 11, 0).toISOString(),
      at(2026, 0, 5, 11, 30).toISOString(),
    ]);
  });

  it('returns nothing for a count of zero or less', () => {
    expect(nextRuns('0 6 * * *', 0, at(2026, 0, 5, 5, 0))).toEqual([]);
    expect(nextRuns('0 6 * * *', -3, at(2026, 0, 5, 5, 0))).toEqual([]);
  });

  it('throws for an expression the scheduler cannot run', () => {
    expect(() => nextRuns('nope', 3, at(2026, 0, 5, 5, 0))).toThrow(CronExpressionError);
  });

  it('agrees with computeNextRunAt about the first run', () => {
    // The editor's preview rail and the scheduler's tick must not disagree: the tick
    // calls `computeNextRunAt`, the rail calls `nextRuns`.
    const from = at(2026, 0, 5, 10, 7);
    expect(nextRuns('*/30 * * * *', 1, from)[0]).toBe(computeNextRunAt('*/30 * * * *', from));
  });
});

describe('describeCron', () => {
  it('describes the shapes the schedule builder produces', () => {
    // Every N minutes / hours.
    expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes');
    expect(describeCron('*/30 * * * *')).toBe('Every 30 minutes');
    expect(describeCron('*/1 * * * *')).toBe('Every minute');
    expect(describeCron('* * * * *')).toBe('Every minute');
    expect(describeCron('30 */4 * * *')).toBe('Every 4 hours at :30');
    expect(describeCron('0 */1 * * *')).toBe('Every hour at :00');
    // Hourly.
    expect(describeCron('0 * * * *')).toBe('Every hour at :00');
    expect(describeCron('30 * * * *')).toBe('Every hour at :30');
    // Daily / weekday / named days.
    expect(describeCron('0 6 * * *')).toBe('Every day at 6:00 AM');
    expect(describeCron('15 6 * * *')).toBe('Every day at 6:15 AM');
    expect(describeCron('0 18 * * *')).toBe('Every day at 6:00 PM');
    expect(describeCron('0 9 * * 1-5')).toBe('Every weekday at 9:00 AM');
    expect(describeCron('0 2 * * 0')).toBe('Every Sunday at 2:00 AM');
    expect(describeCron('0 9 * * 1,3,5')).toBe('Every Monday, Wednesday, Friday at 9:00 AM');
    expect(describeCron('0 9 * * MON,WED')).toBe('Every Monday, Wednesday at 9:00 AM');
    // Monthly.
    expect(describeCron('0 6 1 * *')).toBe('Monthly on day 1 at 6:00 AM');
    expect(describeCron('0 6 15 * *')).toBe('Monthly on day 15 at 6:00 AM');
  });

  it('renders midnight and noon as 12, not 0', () => {
    expect(describeCron('0 0 * * *')).toBe('Every day at 12:00 AM');
    expect(describeCron('0 12 * * *')).toBe('Every day at 12:00 PM');
  });

  it('sorts a day list, however it was typed', () => {
    expect(describeCron('0 9 * * 5,1')).toBe('Every Monday, Friday at 9:00 AM');
    // Names work too, but the parser refuses to mix a name with its own number, so that
    // expression never reaches the label.
    expect(describeCron('0 9 * * MON,1')).toBe('Custom schedule');
  });

  it('reads a full week of days as daily', () => {
    expect(describeCron('0 2 * * 0,1,2,3,4,5,6')).toBe('Every day at 2:00 AM');
  });

  it('says "Custom schedule" rather than guessing', () => {
    // Shapes this deliberately does not describe: a label a reader cannot trust is
    // worse than the raw expression, which the panel renders beside the label.
    expect(describeCron('0 6 * 12 *')).toBe('Custom schedule'); // a month field
    expect(describeCron('0 6 * * 1-3')).toBe('Custom schedule'); // a day range
    expect(describeCron('0-5 6 * * *')).toBe('Custom schedule'); // a minute range
    expect(describeCron('0 6 1 * 1')).toBe('Custom schedule'); // day-of-month *and* day-of-week
    // A step wider than the field: the parser accepts it, but "every 240 minutes" is not
    // what it does, so no label is offered.
    expect(describeCron('*/240 * * * *')).toBe('Custom schedule');
    expect(describeCron('0 */25 * * *')).toBe('Custom schedule');
  });

  it('says "Custom schedule" for an expression the scheduler rejects', () => {
    // A label for something that cannot run would be worse than no label.
    expect(describeCron('@daily')).toBe('Custom schedule');
    expect(describeCron('nope')).toBe('Custom schedule');
    expect(describeCron('')).toBe('Custom schedule');
  });
});

describe('the shared field tables', () => {
  it('lists the fields in cron order', () => {
    expect(CRON_FIELDS).toEqual(['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek']);
  });

  it('caps each field where the parser does', () => {
    // The panel's builder clamps to these, so it cannot compose an expression the
    // server would then reject.
    expect(CRON_FIELD_LIMITS.minute).toEqual({ min: 0, max: 59 });
    expect(CRON_FIELD_LIMITS.hour).toEqual({ min: 0, max: 23 });
    expect(CRON_FIELD_LIMITS.dayOfMonth).toEqual({ min: 1, max: 31 });
    expect(CRON_FIELD_LIMITS.month).toEqual({ min: 1, max: 12 });
    expect(CRON_FIELD_LIMITS.dayOfWeek).toEqual({ min: 0, max: 6 });
  });
});
