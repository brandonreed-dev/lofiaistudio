/**
 * The local-day window a panel's run figures are measured over.
 *
 * These began in the Agents panel's `agentHelpers`, but the Skills panel measures the same
 * kind of window over its own run collection, and a panel importing another panel's module
 * is how one panel's file layout becomes another's dependency (the reason `lib/keyboard.ts`
 * and `textRuntimeParams.ts` were moved out). `agentHelpers` re-exports them, so that panel's
 * call sites and tests are unchanged.
 *
 * **Local days, deliberately.** A series drawn in days has to bucket by the day the person
 * is living in, not by UTC — otherwise a run at 11pm lands in tomorrow's column for half the
 * world and the chart disagrees with the timestamps beside it.
 */

/** Local calendar day (`YYYY-MM-DD`). */
export function toDateKey(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** The `days` local day keys ending today, oldest first. */
export function windowDayKeys(now: Date = new Date(), days = 7): string[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    keys.push(toDateKey(day));
  }
  return keys;
}

/** The instant a window starts — the `from` a runs query sends, at local midnight. */
export function runWindowStart(now: Date = new Date(), days = 7): string {
  const start = new Date(now);
  start.setDate(start.getDate() - (days - 1));
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}
