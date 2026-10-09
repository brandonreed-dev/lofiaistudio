import { CronExpressionParser } from 'cron-parser';

/**
 * Cron scheduling for Studio tasks, on top of `cron-parser`.
 *
 * This replaced a hand-rolled parser that read only the minute and hour fields. A
 * day-of-month, month or day-of-week expression was silently ignored — `0 6 1 * *`
 * (the 1st of each month) fired *daily* — and anything it could not read, including a
 * step in any field but minutes, quietly fell back to "in 30 minutes". A schedule that
 * runs at the wrong time is worse than one that refuses to save, so an unsupported
 * expression now throws.
 *
 * Two old behaviours are deliberately not preserved:
 *  - A step in the minute field meant "N minutes from now", so runs drifted
 *    (10:07 → 10:37 → 11:07 …). Real cron aligns to the clock, so the every-30-minutes
 *    form now means :00 and :30.
 *  - The +30-minute fallback is gone; see above.
 *
 * Only the standard 5-field form is accepted. `cron-parser` also understands `@daily`
 * and 6-field (seconds) expressions, but the Studio's schedule UI and every stored task
 * use 5 fields, and silently accepting the others would change when a saved schedule
 * fires.
 */

/** Thrown for an expression the Studio does not support. */
export class CronExpressionError extends Error {
  constructor(expression: string, reason: string) {
    super(`Unsupported cron expression "${expression}": ${reason}`);
    this.name = 'CronExpressionError';
  }
}

/** Fields in the supported form: minute, hour, day-of-month, month, day-of-week. */
const FIELD_COUNT = 5;

/**
 * Parse a 5-field cron expression, throwing {@link CronExpressionError} with a reason
 * when it is not usable.
 */
export function parseCron(expression: string, from = new Date()) {
  const trimmed = (expression ?? '').trim();
  if (trimmed === '') {
    throw new CronExpressionError(String(expression), 'the expression is empty');
  }

  const fields = trimmed.split(/\s+/);
  if (fields.length !== FIELD_COUNT) {
    throw new CronExpressionError(
      expression,
      `expected ${FIELD_COUNT} fields (minute hour day-of-month month day-of-week), got ${fields.length}`,
    );
  }

  try {
    return CronExpressionParser.parse(trimmed, { currentDate: from });
  } catch (error) {
    throw new CronExpressionError(expression, error instanceof Error ? error.message : String(error));
  }
}

/** True when the Studio can schedule `expression`. Used to validate tasks on save. */
export function isValidCron(expression: string): boolean {
  try {
    parseCron(expression);
    return true;
  } catch {
    return false;
  }
}

/**
 * The next time `cron` fires after `from`, as an ISO string.
 *
 * Throws {@link CronExpressionError} for anything unsupported — callers must decide
 * what to do about it rather than being handed a plausible-looking default.
 */
export function computeNextRunAt(cron: string, from = new Date()): string {
  return parseCron(cron, from).next().toDate().toISOString();
}
