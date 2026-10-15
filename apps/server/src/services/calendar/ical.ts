/**
 * iCalendar (RFC 5545) reading and writing for CalDAV calendar sync.
 *
 * Deliberately minimal: the only component this app needs is `VEVENT`, and the
 * only properties it stores are the summary, the times and the description. A
 * full iCalendar library would be a new dependency for a fraction of its surface.
 *
 * **Timezone handling.** This app stores a local day plus minutes-from-midnight,
 * so:
 *   - a UTC timestamp (`…Z`) is converted to the machine's local time;
 *   - a floating time is taken at face value;
 *   - a `TZID` timestamp is also taken at face value, because resolving a real
 *     timezone needs a tz database. Writing always emits floating local time, so a
 *     round trip through this app does not shift an event.
 * Recurrence (`RRULE`) is not expanded: the master event is stored as-is, which is
 * documented in `docs/calendar.md`.
 */

export interface ParsedCalendarEvent {
  /** The provider's `UID`. */
  uid: string;
  summary: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  startMinutes: number;
  endMinutes: number;
  description?: string;
  allDay: boolean;
}

/** A value being written into a VEVENT. */
export interface CalendarEventInput {
  name: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  notes?: string;
}

/** Unfold folded lines (RFC 5545 §3.1: a CRLF followed by a space or tab). */
function unfold(ics: string): string[] {
  return ics
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r\n|\n/);
}

/** Undo the TEXT escaping iCalendar applies to property values. */
export function unescapeText(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

/** Apply the TEXT escaping iCalendar requires. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

/** `YYYYMMDD` → `YYYY-MM-DD`, or null when the value is not a date. */
function parseDateValue(value: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

interface ParsedDateTime {
  date: string;
  minutes: number;
}

/**
 * Parse a `DTSTART`/`DTEND` value into a local day + minutes.
 *
 * `utc` decides whether the value is converted to local time (a `…Z` stamp) or
 * taken at face value (floating time, or a `TZID` this app cannot resolve).
 */
function parseDateTimeValue(value: string, utc: boolean): ParsedDateTime | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, , zulu] = match;
  const isUtc = utc || Boolean(zulu);
  if (isUtc) {
    const at = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)));
    const local = `${localDateKey(at)}`;
    return { date: local, minutes: at.getHours() * 60 + at.getMinutes() };
  }
  return {
    date: `${year}-${month}-${day}`,
    minutes: Number(hour) * 60 + Number(minute),
  };
}

/** A `Date` as a local `YYYY-MM-DD`. */
function localDateKey(date: Date): string {
  const month = `0${date.getMonth() + 1}`.slice(-2);
  const day = `0${date.getDate()}`.slice(-2);
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Split a content line into its name + parameters and its value. */
function splitProperty(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const colon = line.indexOf(':');
  if (colon === -1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const [name, ...paramParts] = head.split(';');
  const params: Record<string, string> = {};
  for (const part of paramParts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return { name: (name ?? '').toUpperCase(), params, value };
}

/**
 * Parse every `VEVENT` in an iCalendar payload.
 *
 * Events without a `UID` are skipped: without one there is nothing stable to
 * match a later sync pass against, so storing them would duplicate the calendar
 * on every pass. Events without a usable start are skipped for the same reason.
 */
export function parseCalendarEvents(ics: string): ParsedCalendarEvent[] {
  const lines = unfold(ics);
  const events: ParsedCalendarEvent[] = [];
  let current: Record<string, { value: string; params: Record<string, string> }> | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^BEGIN:VEVENT$/i.test(trimmed)) {
      current = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(trimmed)) {
      if (current) {
        const parsed = toEvent(current);
        if (parsed) events.push(parsed);
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const property = splitProperty(trimmed);
    if (!property) continue;
    // First occurrence wins: DTSTART/DTEND appear once, and UID never repeats.
    if (!current[property.name]) current[property.name] = { value: property.value, params: property.params };
  }

  return events;
}

/** Turn one parsed VEVENT's properties into an event, or null when unusable. */
function toEvent(
  properties: Record<string, { value: string; params: Record<string, string> }>,
): ParsedCalendarEvent | null {
  const uid = properties.UID?.value?.trim();
  if (!uid) return null;

  const dtStart = properties.DTSTART;
  if (!dtStart) return null;
  const allDay = dtStart.params.VALUE === 'DATE';
  const start = allDay
    ? (() => {
        const date = parseDateValue(dtStart.value);
        return date ? { date, minutes: 0 } : null;
      })()
    : parseDateTimeValue(dtStart.value, false);
  if (!start) return null;

  const dtEnd = properties.DTEND;
  const end = dtEnd
    ? dtEnd.params.VALUE === 'DATE'
      ? (() => {
          const date = parseDateValue(dtEnd.value);
          return date ? { date, minutes: 0 } : null;
        })()
      : parseDateTimeValue(dtEnd.value, false)
    : null;

  // An all-day event with no end covers its own day; a timed one defaults to an
  // hour, and anything that would end at or before the start is clamped.
  let endDate = start.date;
  let endMinutes = allDay ? 24 * 60 : start.minutes + 60;
  if (end) {
    endDate = end.date;
    // A DTEND of midnight on the following day is how an all-day event ends.
    endMinutes = end.date !== start.date && end.minutes === 0 ? 24 * 60 : end.minutes;
  }
  if (endDate !== start.date) endMinutes = Math.max(start.minutes + 15, 24 * 60);
  if (endMinutes <= start.minutes) endMinutes = Math.min(24 * 60, start.minutes + 15);

  const description = properties.DESCRIPTION ? unescapeText(properties.DESCRIPTION.value) : undefined;
  return {
    uid,
    summary: properties.SUMMARY ? unescapeText(properties.SUMMARY.value) : 'Untitled',
    date: start.date,
    startMinutes: start.minutes,
    endMinutes,
    ...(description ? { description } : {}),
    allDay,
  };
}

/** `2026-10-15` + 540 → `20261015T090000` (floating local time). */
function formatLocalDateTime(dateKey: string, minutes: number): string {
  const [year, month, day] = dateKey.split('-');
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${year}${month}${day}T${`0${hours}`.slice(-2)}${`0${mins}`.slice(-2)}00`;
}

/**
 * Serialize one event as a complete VCALENDAR payload.
 *
 * Times are written as floating local time, which is what this app stores — so
 * reading back what was written never shifts the event by an offset.
 */
export function serializeCalendarEvent(
  event: CalendarEventInput,
  options: { uid: string; dtstamp?: string; sequence?: number },
): string {
  const dtstamp = (options.dtstamp ?? new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LoFi AI Studio//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${options.uid}`,
    `DTSTAMP:${dtstamp}`,
    `SEQUENCE:${options.sequence ?? 0}`,
    `DTSTART:${formatLocalDateTime(event.date, event.startMinutes)}`,
    `DTEND:${formatLocalDateTime(event.date, Math.min(event.endMinutes, 24 * 60))}`,
    `SUMMARY:${escapeText(event.name)}`,
  ];
  if (event.notes) lines.push(`DESCRIPTION:${escapeText(event.notes)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR', '');
  return lines.join('\r\n');
}
