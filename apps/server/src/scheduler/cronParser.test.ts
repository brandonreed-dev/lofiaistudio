import { describe, expect, it } from 'vitest';
import { computeNextRunAt } from './cronParser.js';

/**
 * Characterization tests for the hand-rolled cron parser.
 *
 * These pin the behavior the refactor must *preserve* (5-field `M H * * *`,
 * step-in-minute intervals, the +30min fallback) and explicitly document the
 * cases the current implementation gets **wrong**: day-of-month, day-of-week,
 * month, and a step in any field other than minutes are all silently ignored.
 * Step 11 replaces this with a real cron library, at which point the
 * "documented gaps" block below must be updated to assert correct cron
 * semantics (and unsupported expressions must throw instead of falling back).
 */

/** Local-time constructor so expectations are timezone-independent. */
const at = (year: number, month: number, day: number, hour: number, minute: number) =>
  new Date(year, month, day, hour, minute, 0, 0);

const plusMinutes = (from: Date, minutes: number) =>
  new Date(from.getTime() + minutes * 60 * 1000).toISOString();

describe('computeNextRunAt', () => {
  describe('preserved behavior', () => {
    it('advances by the interval for a step-in-minutes field', () => {
      const from = at(2026, 0, 5, 10, 7);
      expect(computeNextRunAt('*/30 * * * *', from)).toBe(plusMinutes(from, 30));
      expect(computeNextRunAt('*/5 * * * *', from)).toBe(plusMinutes(from, 5));
      expect(computeNextRunAt('*/1 * * * *', from)).toBe(plusMinutes(from, 1));
    });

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

    it('falls back to +30 minutes for anything it cannot parse', () => {
      const from = at(2026, 0, 5, 10, 7);
      const fallback = plusMinutes(from, 30);
      // Wrong field count.
      expect(computeNextRunAt('0 6 * *', from)).toBe(fallback);
      expect(computeNextRunAt('@daily', from)).toBe(fallback);
      // A step in a field other than minutes.
      expect(computeNextRunAt('0 */2 * * *', from)).toBe(fallback);
      // A non-numeric or zero minute step falls back to the 30-minute default.
      expect(computeNextRunAt('*/x * * * *', from)).toBe(fallback);
      expect(computeNextRunAt('*/0 * * * *', from)).toBe(fallback);
    });
  });

  describe('documented gaps (Step 11 must fix these)', () => {
    it('ignores day-of-month and fires daily instead', () => {
      // "0 6 1 * *" means the 1st of every month, but only the minute/hour
      // fields are read, so it returns today/tomorrow at 06:00.
      expect(computeNextRunAt('0 6 1 * *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
    });

    it('ignores day-of-week (named or numeric) and fires daily instead', () => {
      expect(computeNextRunAt('0 6 * * MON', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
      expect(computeNextRunAt('0 6 * * 1', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
    });

    it('ignores the month field', () => {
      expect(computeNextRunAt('0 6 * 12 *', at(2026, 0, 5, 5, 0))).toBe(at(2026, 0, 5, 6, 0).toISOString());
    });
  });
});
