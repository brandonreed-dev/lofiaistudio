import type { DashboardBucket, DashboardRange, DashboardWindow } from './types/dashboard.js';

/**
 * Range/window/bucket rules for the Dashboard.
 *
 * One implementation shared by the server aggregation and the web panel, so the
 * chart, the previous-period comparison and the KPI deltas cannot disagree about
 * where a day starts.
 *
 * **Timezone.** All calculations use the caller's `getTimezoneOffset()` value
 * (minutes to add to local time to reach UTC), passed explicitly so the server
 * can bucket by the browser's local days. Local-day boundaries are derived from
 * shifted UTC date parts rather than fixed millisecond arithmetic, so a DST
 * change cannot silently move an event into the previous day.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** The wall-clock instant as UTC fields (local time represented as UTC). */
function shifted(date: Date, tzOffsetMinutes: number): Date {
  return new Date(date.getTime() - tzOffsetMinutes * MINUTE_MS);
}

/** The UTC instant of local midnight for the date `date` falls on. */
function localMidnight(date: Date, tzOffsetMinutes: number): Date {
  const local = shifted(date, tzOffsetMinutes);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + tzOffsetMinutes * MINUTE_MS,
  );
}

/** Local midnight `days` away from `date` (negative goes back). */
function addLocalDays(date: Date, days: number, tzOffsetMinutes: number): Date {
  const local = shifted(date, tzOffsetMinutes);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days) + tzOffsetMinutes * MINUTE_MS,
  );
}

function hourLabel(hour: number): string {
  return `${hour % 12 || 12}${hour < 12 ? 'a' : 'p'}`;
}

function weekdayLabel(date: Date, tzOffsetMinutes: number): string {
  return WEEKDAYS[shifted(date, tzOffsetMinutes).getUTCDay()] ?? '';
}

function dateLabel(date: Date, tzOffsetMinutes: number): string {
  const local = shifted(date, tzOffsetMinutes);
  return `${local.getUTCMonth() + 1}/${local.getUTCDate()}`;
}

/** The local date key (via UTC parts) for an instant. */
function localDateKey(date: Date, tzOffsetMinutes: number): number {
  const local = shifted(date, tzOffsetMinutes);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
}

/**
 * Compute the current and previous windows for a range.
 *
 * - `today` is 24 hourly buckets from local midnight; the previous window is
 *   yesterday's *same elapsed span*, so a 9 a.m. comparison is not made against
 *   a full day.
 * - `7d` / `30d` are that many local days, ending now.
 * - `90d` is 30 three-day buckets, ending today.
 */
export function dashboardWindow(
  range: DashboardRange,
  now: Date = new Date(),
  tzOffsetMinutes: number = now.getTimezoneOffset(),
): DashboardWindow {
  const today = localMidnight(now, tzOffsetMinutes);

  if (range === 'today') {
    const from = today;
    const bucketStarts = Array.from({ length: 24 }, (_, index) => new Date(from.getTime() + index * HOUR_MS));
    const previousFrom = addLocalDays(from, -1, tzOffsetMinutes);
    const elapsed = now.getTime() - from.getTime();
    return {
      range,
      bucket: 'hour',
      from: from.toISOString(),
      to: now.toISOString(),
      previousFrom: previousFrom.toISOString(),
      previousTo: new Date(previousFrom.getTime() + elapsed).toISOString(),
      bucketStarts: bucketStarts.map((date) => date.toISOString()),
      labels: bucketStarts.map((date) => hourLabel(shifted(date, tzOffsetMinutes).getUTCHours())),
    };
  }

  if (range === '90d') {
    // 90 calendar days including today, grouped into 30 three-day buckets.
    const from = addLocalDays(today, -89, tzOffsetMinutes);
    const bucketStarts = Array.from({ length: 30 }, (_, index) => addLocalDays(from, index * 3, tzOffsetMinutes));
    return {
      range,
      bucket: '3day',
      from: from.toISOString(),
      to: now.toISOString(),
      previousFrom: addLocalDays(from, -90, tzOffsetMinutes).toISOString(),
      previousTo: from.toISOString(),
      bucketStarts: bucketStarts.map((date) => date.toISOString()),
      labels: bucketStarts.map((date) => dateLabel(date, tzOffsetMinutes)),
    };
  }

  const days = range === '7d' ? 7 : 30;
  const from = addLocalDays(today, -(days - 1), tzOffsetMinutes);
  const bucketStarts = Array.from({ length: days }, (_, index) => addLocalDays(from, index, tzOffsetMinutes));
  return {
    range,
    bucket: 'day',
    from: from.toISOString(),
    to: now.toISOString(),
    previousFrom: addLocalDays(from, -days, tzOffsetMinutes).toISOString(),
    previousTo: from.toISOString(),
    bucketStarts: bucketStarts.map((date) => date.toISOString()),
    labels: bucketStarts.map((date) =>
      range === '7d' ? weekdayLabel(date, tzOffsetMinutes) : dateLabel(date, tzOffsetMinutes),
    ),
  };
}

/**
 * Bucket index for an instant inside a window anchored at `anchorIso`.
 *
 * Returns `null` before the anchor. Callers check membership against the
 * window's own bounds; this only answers "which bucket would this land in".
 */
function bucketIndexFrom(
  createdAt: string,
  anchorIso: string,
  bucket: DashboardBucket,
  count: number,
  tzOffsetMinutes: number,
): number | null {
  const time = Date.parse(createdAt);
  const anchor = Date.parse(anchorIso);
  if (Number.isNaN(time) || Number.isNaN(anchor) || time < anchor) return null;

  if (bucket === 'hour') {
    return Math.max(0, Math.min(count - 1, Math.floor((time - anchor) / HOUR_MS)));
  }

  const days = Math.floor(
    (localDateKey(new Date(time), tzOffsetMinutes) - localDateKey(new Date(anchor), tzOffsetMinutes)) / DAY_MS,
  );
  if (days < 0) return null;
  return Math.max(0, Math.min(count - 1, bucket === '3day' ? Math.floor(days / 3) : days));
}

/** Bucket index inside the current window, or `null` when outside it. */
export function dashboardBucketIndex(
  createdAt: string,
  window: DashboardWindow,
  tzOffsetMinutes: number,
): number | null {
  const time = Date.parse(createdAt);
  if (Number.isNaN(time)) return null;
  if (time < Date.parse(window.from) || time > Date.parse(window.to)) return null;
  return bucketIndexFrom(createdAt, window.from, window.bucket, window.bucketStarts.length, tzOffsetMinutes);
}

/** Bucket index inside the previous window, or `null` when outside it. */
export function dashboardPreviousBucketIndex(
  createdAt: string,
  window: DashboardWindow,
  tzOffsetMinutes: number,
): number | null {
  const time = Date.parse(createdAt);
  if (Number.isNaN(time)) return null;
  if (time < Date.parse(window.previousFrom) || time >= Date.parse(window.previousTo)) return null;
  return bucketIndexFrom(createdAt, window.previousFrom, window.bucket, window.bucketStarts.length, tzOffsetMinutes);
}
