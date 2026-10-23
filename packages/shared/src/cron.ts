import { CronExpressionParser } from 'cron-parser';

/**
 * Cron scheduling for Studio jobs, on top of `cron-parser`.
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
 *
 * It lives in `shared` because three readers must give the *same* answer: the
 * scheduler's tick, the `taskSchedules` route validator, and the Jobs panel, which
 * previews the next runs and describes an expression as it is typed. A second
 * implementation in the panel is exactly how the design mock's hand-rolled
 * `cronOK`/`nextCron`/`human` drifted from the server — the same reason
 * `dashboardRange.ts`, `roles.ts` and `authPolicy.ts` are shared.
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

/** The five fields, in order. */
export const CRON_FIELDS = ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'] as const;

export type CronField = (typeof CRON_FIELDS)[number];

/**
 * What each field accepts.
 *
 * Shared so a schedule builder can clamp its inputs to the same range the parser
 * enforces — the panel's "every N minutes" box caps at `CRON_FIELD_LIMITS.minute.max`,
 * which is why the mock had to invent an `every` field to express a 4-hour interval:
 * a minute step stops at 59, so four hours cannot be written in that field.
 */
export const CRON_FIELD_LIMITS: Record<CronField, { min: number; max: number }> = {
  minute: { min: 0, max: 59 },
  hour: { min: 0, max: 23 },
  dayOfMonth: { min: 1, max: 31 },
  month: { min: 1, max: 12 },
  dayOfWeek: { min: 0, max: 6 },
};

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

/** True when the Studio can schedule `expression`. Used to validate jobs on save. */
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

/**
 * The next `count` times `cron` fires after `from`, as ISO strings, in order.
 *
 * Throws {@link CronExpressionError} for anything unsupported. The Jobs editor checks
 * {@link isValidCron} first, so a half-typed expression shows a message rather than
 * taking the preview rail down.
 */
export function nextRuns(cron: string, count: number, from = new Date()): string[] {
  const schedule = parseCron(cron, from);
  const wanted = Math.max(0, Math.floor(count));
  const runs: string[] = [];
  for (let index = 0; index < wanted; index += 1) {
    runs.push(schedule.next().toDate().toISOString());
  }
  return runs;
}

/** Full weekday names, indexed the way cron numbers them (0 = Sunday). */
const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The 3-letter day names `cron-parser` also accepts. */
const WEEKDAY_ALIASES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

function weekdayLabel(day: number): string {
  return WEEKDAY_LABELS[day] ?? String(day);
}

/** `12` → 12; anything else → `null`. */
function integerField(field: string): number | null {
  return /^\d+$/.test(field) ? Number(field) : null;
}

/** A step field (`*` slash N) → N; anything else → `null`. */
function stepField(field: string): number | null {
  const match = /^\*\/(\d+)$/.exec(field);
  return match ? Number(match[1]) : null;
}

/** `1`, `1,3`, `MON` or `MON,WED` → day numbers; anything richer → `null`. */
function weekdayList(field: string): number[] | null {
  const days: number[] = [];
  for (const part of field.split(',')) {
    const numeric = integerField(part);
    if (numeric !== null) {
      if (numeric > 6) return null;
      days.push(numeric);
      continue;
    }
    const alias = WEEKDAY_ALIASES[part.toUpperCase()];
    if (alias === undefined) return null;
    days.push(alias);
  }
  return days.length ? days : null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** `6:05 AM` — the shape the Jobs panel renders everywhere else. */
function clockLabel(hour: number, minute: number): string {
  return `${hour % 12 || 12}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * A human label for the expressions the Studio's schedule builder produces, plus the
 * shapes the seed and the docs use — or `'Custom schedule'`.
 *
 * Deliberately a *closed* set rather than a general cron describer. A label a reader
 * cannot trust is worse than the raw expression, so anything not recognised here (a
 * range, a month field, a multi-value minute) reads as "Custom schedule" — which is
 * true — and the panel always renders the expression beside the label.
 */
export function describeCron(expression: string): string {
  if (!isValidCron(expression)) return 'Custom schedule';

  const [minute = '', hour = '', dayOfMonth = '', month = '', dayOfWeek = ''] = expression.trim().split(/\s+/);

  // The builder never produces a month field, and "every day in December" is not a
  // description worth guessing at.
  if (month !== '*') return 'Custom schedule';

  // Every field wild: the expression most people type first.
  if (minute === '*' && hour === '*' && dayOfMonth === '*' && dayOfWeek === '*') return 'Every minute';

  const minuteStep = stepField(minute);
  if (minuteStep !== null && hour === '*' && dayOfMonth === '*' && dayOfWeek === '*') {
    // A step wider than the field is accepted by the parser but does not mean what it
    // reads as, so it is not described. The builder clamps to the same maximum, which is
    // why "every 4 hours" is written in the hour field rather than as `*` slash 240.
    if (minuteStep > CRON_FIELD_LIMITS.minute.max) return 'Custom schedule';
    return minuteStep === 1 ? 'Every minute' : `Every ${minuteStep} minutes`;
  }

  const minuteValue = integerField(minute);
  if (minuteValue === null) return 'Custom schedule';

  const hourStep = stepField(hour);
  if (hourStep !== null && dayOfMonth === '*' && dayOfWeek === '*') {
    if (hourStep > CRON_FIELD_LIMITS.hour.max) return 'Custom schedule';
    return hourStep === 1 ? `Every hour at :${pad(minuteValue)}` : `Every ${hourStep} hours at :${pad(minuteValue)}`;
  }
  if (hour === '*' && dayOfMonth === '*' && dayOfWeek === '*') {
    return `Every hour at :${pad(minuteValue)}`;
  }

  const hourValue = integerField(hour);
  if (hourValue === null) return 'Custom schedule';
  const time = clockLabel(hourValue, minuteValue);

  if (dayOfMonth === '*' && dayOfWeek === '*') return `Every day at ${time}`;
  if (dayOfMonth === '*' && dayOfWeek === '1-5') return `Every weekday at ${time}`;

  if (dayOfMonth === '*' && dayOfWeek !== '*') {
    const days = weekdayList(dayOfWeek);
    if (!days) return 'Custom schedule';
    // Sorted, because a reader expects Monday before Friday whatever order it was typed
    // in. The parser rejects a duplicated day list, so there is nothing to de-duplicate.
    const sorted = [...days].sort((a, b) => a - b);
    // Seven days is the daily case, whatever spelling got us here.
    if (sorted.length === 7) return `Every day at ${time}`;
    return `Every ${sorted.map(weekdayLabel).join(', ')} at ${time}`;
  }

  const dayOfMonthValue = integerField(dayOfMonth);
  if (dayOfMonthValue !== null && dayOfWeek === '*') {
    return `Monthly on day ${dayOfMonthValue} at ${time}`;
  }

  return 'Custom schedule';
}
