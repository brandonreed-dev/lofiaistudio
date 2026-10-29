/**
 * The Google Calendar client.
 *
 * Google publishes a CalDAV endpoint, but it refuses an app password — reaching it needs the
 * OAuth token from the **calendar** sign-in, and the REST API is simpler than CalDAV over OAuth.
 * So Gmail's calendar path is this client rather than `caldavClient`.
 *
 * Times are exchanged as RFC3339 instants (`start.dateTime` + `timeZone`), which Google returns
 * **with an offset** (`2026-10-15T10:00:00+02:00`), unlike Graph's naive UTC wall clock. Both are
 * read through `Date` and converted to this app's local day + minutes in exactly one place.
 *
 * An all-day event is a **date**, not an instant (`start.date`), so it is taken verbatim: converting
 * it would move it a day for anyone east or west of UTC.
 */

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3';
const PAGE_SIZE = 250;
/** Minutes in a day — an all-day event covers all of them. */
const MINUTES_IN_DAY = 24 * 60;

export class GoogleCalendarError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GoogleCalendarError';
  }
}

/** Google's date-or-instant wrapper: one of the two is present. */
export interface GoogleDate {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

/** One event as the Calendar API returns it. */
export interface GoogleEvent {
  id: string;
  iCalUID?: string;
  summary?: string;
  description?: string;
  start: GoogleDate;
  end: GoogleDate;
}

/** The shape this app stores, mirroring `mapGraphEvent` and `ParsedCalendarEvent`. */
export interface MappedGoogleEvent {
  uid: string;
  summary: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  description?: string;
  allDay: boolean;
}

export type GoogleFetch = (url: string, init: RequestInit) => Promise<Response>;

/** A `Date` as a local `YYYY-MM-DD`. */
function localDateKey(date: Date): string {
  const month = `0${date.getMonth() + 1}`.slice(-2);
  const day = `0${date.getDate()}`.slice(-2);
  return `${date.getFullYear()}-${month}-${day}`;
}

/** `2026-10-15` + 540 → the RFC3339 instant Google expects for a timed event. */
export function localToRfc3339(dateKey: string, minutes: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const at = new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 0, minutes);
  return at.toISOString();
}

/**
 * A Google event in this app's model.
 *
 * `start.date` (all-day) wins over `start.dateTime`: Google sends both for a timed event's
 * neighbouring days, and only the date form survives a timezone.
 */
export function mapGoogleEvent(event: GoogleEvent): MappedGoogleEvent | null {
  const start = event.start ?? {};
  const summary = event.summary?.trim() || 'Untitled';

  if (typeof start.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(start.date)) {
    return {
      uid: event.iCalUID || event.id,
      summary,
      date: start.date,
      startMinutes: 0,
      endMinutes: MINUTES_IN_DAY,
      ...(event.description ? { description: event.description } : {}),
      allDay: true,
    };
  }

  if (typeof start.dateTime !== 'string' || !start.dateTime) return null;
  const startsAt = new Date(start.dateTime);
  if (Number.isNaN(startsAt.getTime())) return null;

  const endsAt = new Date(event.end?.dateTime ?? '');
  const startMinutes = startsAt.getHours() * 60 + startsAt.getMinutes();
  let endMinutes = MINUTES_IN_DAY;
  if (!Number.isNaN(endsAt.getTime()) && localDateKey(endsAt) === localDateKey(startsAt)) {
    endMinutes = endsAt.getHours() * 60 + endsAt.getMinutes();
    // A zero-length event would be invisible in the grid.
    if (endMinutes <= startMinutes) endMinutes = Math.min(MINUTES_IN_DAY, startMinutes + 15);
  }

  return {
    uid: event.iCalUID || event.id,
    summary,
    date: localDateKey(startsAt),
    startMinutes,
    endMinutes,
    ...(event.description ? { description: event.description } : {}),
    allDay: false,
  };
}

/** The JSON body Google expects for an insert or patch. */
export function googleEventPayload(event: {
  name: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  notes?: string;
}): Record<string, unknown> {
  return {
    summary: event.name,
    start: { dateTime: localToRfc3339(event.date, event.startMinutes) },
    end: { dateTime: localToRfc3339(event.date, Math.min(event.endMinutes, MINUTES_IN_DAY)) },
    ...(event.notes ? { description: event.notes } : {}),
  };
}

/** Turn a Calendar API failure into something the account row can show. */
function describeGoogleFailure(status: number, body: string): string {
  const message = (() => {
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string; status?: string } };
      return parsed.error?.message ?? parsed.error?.status;
    } catch {
      return body.slice(0, 160);
    }
  })();
  const detail = message ? ` — ${message}` : '';
  switch (status) {
    case 401:
      return 'The calendar sign-in expired. Connect the calendar again.';
    case 403:
      return `Google refused calendar access${detail}. The OAuth client needs the calendar scope, and the project may need the Calendar API enabled.`;
    case 404:
    case 410:
      return 'That event no longer exists on the server.';
    case 412:
      return 'The event changed on the server since it was last synced.';
    default:
      return `Google Calendar returned HTTP ${status}${detail}`;
  }
}

export class GoogleCalendarClient {
  constructor(
    private readonly accessToken: string,
    private readonly fetchImpl: GoogleFetch = (url, init) => fetch(url, init),
    private readonly calendarId: string = 'primary',
  ) {}

  private async call(method: string, path: string, body?: unknown) {
    const response = await this.fetchImpl(`${CALENDAR_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new GoogleCalendarError(describeGoogleFailure(response.status, text), response.status);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }

  /**
   * Events in a window.
   *
   * `singleEvents=true` expands a recurring series into its occurrences — the grid shows what is
   * happening, not the rule that produced it — and `orderBy=startTime` needs it. The window is sent
   * as UTC instants, and Google answers in each event's own zone; the mapping converts.
   */
  async listEvents(startUtc: string, endUtc: string): Promise<GoogleEvent[]> {
    const events: GoogleEvent[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        timeMin: startUtc,
        timeMax: endUtc,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: String(PAGE_SIZE),
      });
      if (pageToken) params.set('pageToken', pageToken);
      const page = (await this.call(
        'GET',
        `/calendars/${encodeURIComponent(this.calendarId)}/events?${params.toString()}`,
      )) as { items?: GoogleEvent[]; nextPageToken?: string };
      events.push(...(page.items ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);

    return events;
  }

  /** Create an event. Google assigns the id and the iCalUID. */
  async createEvent(body: Record<string, unknown>): Promise<GoogleEvent> {
    return (await this.call(
      'POST',
      `/calendars/${encodeURIComponent(this.calendarId)}/events`,
      body,
    )) as unknown as GoogleEvent;
  }

  /** Patch an event: only the fields sent change, which is what a local edit means. */
  async updateEvent(eventId: string, body: Record<string, unknown>): Promise<GoogleEvent> {
    return (await this.call(
      'PATCH',
      `/calendars/${encodeURIComponent(this.calendarId)}/events/${encodeURIComponent(eventId)}`,
      body,
    )) as unknown as GoogleEvent;
  }

  async deleteEvent(eventId: string): Promise<void> {
    await this.call(
      'DELETE',
      `/calendars/${encodeURIComponent(this.calendarId)}/events/${encodeURIComponent(eventId)}`,
    );
  }
}
