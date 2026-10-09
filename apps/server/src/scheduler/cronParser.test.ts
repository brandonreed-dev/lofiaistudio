import { describe, expect, it } from 'vitest';
import { computeNextRunAt, CronExpressionError, isValidCron, parseCron } from './cronParser.js';

/**
 * The parsing itself is `cron-parser`; these tests pin the contract the Studio exposes on
 * top of it — and, just as importantly, the two places where it deliberately differs
 * from the hand-rolled parser it replaced (see `cronParser.ts`).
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
      expect(() => computeNextRunAt('nope', at(2026, 0, 5, 5, 0))).toThrow(
        /Unsupported cron expression "nope"/,
      );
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
});

describe('parseCron', () => {
  it('hands back an iterator the caller can step', () => {
    const schedule = parseCron('0 6 * * *', at(2026, 0, 5, 5, 0));
    expect(schedule.next().toDate().toISOString()).toBe(at(2026, 0, 5, 6, 0).toISOString());
    expect(schedule.next().toDate().toISOString()).toBe(at(2026, 0, 6, 6, 0).toISOString());
  });
});
