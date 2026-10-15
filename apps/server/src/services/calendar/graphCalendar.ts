/**
 * The Microsoft Graph calendar client.
 *
 * Microsoft has no CalDAV endpoint, so Graph is the only path for Outlook/M365
 * mailboxes — and it needs its own token: AAD issues a token per resource, so the
 * Exchange-scoped mail token is refused by Graph (see `emailOAuth.ts`).
 *
 * All times are exchanged in UTC: the list request sends
 * `Prefer: outlook.timezone="UTC"` and writes send `timeZone: 'UTC'`, so the
 * conversion to this app's local day + minutes happens in exactly one place
 * instead of depending on the mailbox's own timezone setting.
 */

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const PAGE_SIZE = 100;
/** Minutes in a day — an all-day event covers all of them. */
const MINUTES_IN_DAY = 24 * 60;

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

/** Graph's date-time wrapper: a wall clock plus the timezone it is expressed in. */
export interface GraphDateTime {
  dateTime: string;
  timeZone?: string;
}

/** One event as Graph returns it. */
export interface GraphEvent {
  id: string;
  subject: string;
  start: GraphDateTime;
  end: GraphDateTime;
  isAllDay: boolean;
  bodyPreview?: string;
  iCalUId?: string;
}

/** The shape this app stores, mirroring `ParsedCalendarEvent`. */
export interface MappedGraphEvent {
  uid: string;
  summary: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  description?: string;
  allDay: boolean;
}

export type GraphFetch = (url: string, init: RequestInit) => Promise<Response>;

/** A UTC `Date` as a local `YYYY-MM-DD`. */
function localDateKey(date: Date): string {
  const month = `0${date.getMonth() + 1}`.slice(-2);
  const day = `0${date.getDate()}`.slice(-2);
  return `${date.getFullYear()}-${month}-${day}`;
}

/** `2026-10-15` + 540 → the UTC ISO string Graph expects. */
export function localToUtcIso(dateKey: string, minutes: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const at = new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 0, minutes);
  return at.toISOString();
}

/**
 * A Graph event in this app's model.
 *
 * The list request pins the response timezone to UTC, and Graph omits the `Z` when
 * it names a timezone, so a timed value is read as UTC and converted to the
 * machine's local day and minutes.
 *
 * An **all-day** event is date-based, not an instant: converting it would move it
 * to the previous or next day for anyone east or west of UTC, so its date part is
 * taken verbatim and the event covers the whole day.
 */
export function mapGraphEvent(event: GraphEvent): MappedGraphEvent | null {
  const startRaw = event.start?.dateTime;
  if (typeof startRaw !== 'string' || !startRaw) return null;

  if (event.isAllDay) {
    const date = startRaw.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return {
      uid: event.iCalUId || event.id,
      summary: event.subject?.trim() || 'Untitled',
      date,
      startMinutes: 0,
      endMinutes: MINUTES_IN_DAY,
      ...(event.bodyPreview ? { description: event.bodyPreview } : {}),
      allDay: true,
    };
  }

  const start = new Date(asUtcInstant(startRaw));
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(asUtcInstant(event.end?.dateTime ?? ''));
  const startMinutes = start.getHours() * 60 + start.getMinutes();

  let endMinutes: number;
  if (Number.isNaN(end.getTime()) || localDateKey(end) !== localDateKey(start)) {
    endMinutes = MINUTES_IN_DAY;
  } else {
    endMinutes = end.getHours() * 60 + end.getMinutes();
  }
  if (endMinutes <= startMinutes) endMinutes = Math.min(MINUTES_IN_DAY, startMinutes + 15);

  return {
    uid: event.iCalUId || event.id,
    summary: event.subject?.trim() || 'Untitled',
    date: localDateKey(start),
    startMinutes,
    endMinutes,
    ...(event.bodyPreview ? { description: event.bodyPreview } : {}),
    allDay: false,
  };
}

/** Graph's naive wall clock read as the UTC instant the `Prefer` header promised. */
function asUtcInstant(value: string): string {
  if (!value) return value;
  return /(Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`;
}

/** The JSON body Graph expects for a create or patch. */
export function graphEventPayload(event: {
  name: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  notes?: string;
}): Record<string, unknown> {
  return {
    subject: event.name,
    start: { dateTime: localToUtcIso(event.date, event.startMinutes).replace(/Z$/, ''), timeZone: 'UTC' },
    end: {
      dateTime: localToUtcIso(event.date, Math.min(event.endMinutes, MINUTES_IN_DAY)).replace(/Z$/, ''),
      timeZone: 'UTC',
    },
    ...(event.notes ? { body: { contentType: 'text', content: event.notes } } : {}),
  };
}

/** Turn a Graph failure into something the account row can show. */
function describeGraphFailure(status: number, body: string): string {
  const message = (() => {
    try {
      const parsed = JSON.parse(body) as { error?: { message?: string; code?: string } };
      return parsed.error?.message ?? parsed.error?.code;
    } catch {
      return body.slice(0, 160);
    }
  })();
  const detail = message ? ` — ${message}` : '';
  switch (status) {
    case 401:
      return 'The calendar sign-in expired. Connect the calendar again.';
    case 403:
      return `Graph refused calendar access${detail}. The app registration needs the delegated Calendars.ReadWrite permission with admin consent.`;
    case 404:
      return 'That event no longer exists on the server.';
    case 412:
      return 'The event changed on the server since it was last synced.';
    default:
      return `Graph returned HTTP ${status}${detail}`;
  }
}

export class GraphCalendarClient {
  constructor(
    private readonly accessToken: string,
    private readonly fetchImpl: GraphFetch = (url, init) => fetch(url, init),
  ) {}

  private async call(method: string, path: string, body?: unknown, extraHeaders?: Record<string, string>) {
    const response = await this.fetchImpl(`${GRAPH_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extraHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new GraphError(describeGraphFailure(response.status, text), response.status);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }

  /**
   * Events in a UTC window.
   *
   * `calendarView` (rather than `/events`) is what expands the window correctly
   * for a recurring series, and the `Prefer` header pins the response timezone to
   * UTC so the conversion in {@link mapGraphEvent} is deterministic.
   */
  async listEvents(startIso: string, endIso: string): Promise<GraphEvent[]> {
    const params = new URLSearchParams({
      startDateTime: startIso,
      endDateTime: endIso,
      $top: String(PAGE_SIZE),
      $select: 'id,subject,start,end,isAllDay,bodyPreview,iCalUId',
    });
    const events: GraphEvent[] = [];
    let path: string | undefined = `/me/calendarView?${params.toString()}`;

    while (path) {
      const page = await this.call('GET', path, undefined, { Prefer: 'outlook.timezone="UTC"' });
      const value = Array.isArray(page.value) ? (page.value as GraphEvent[]) : [];
      events.push(...value);
      const next = page['@odata.nextLink'];
      path = typeof next === 'string' ? next.replace(GRAPH_BASE, '') : undefined;
    }

    return events;
  }

  /** Create an event; Graph returns the new id (and its iCalUId). */
  async createEvent(payload: Record<string, unknown>): Promise<{ id: string; iCalUId?: string }> {
    const created = await this.call('POST', '/me/events', payload);
    const id = typeof created.id === 'string' ? created.id : '';
    if (!id) throw new GraphError('Graph created the event but returned no id.');
    return { id, ...(typeof created.iCalUId === 'string' ? { iCalUId: created.iCalUId } : {}) };
  }

  /** Patch an existing event. */
  async updateEvent(id: string, payload: Record<string, unknown>): Promise<void> {
    await this.call('PATCH', `/me/events/${encodeURIComponent(id)}`, payload);
  }

  /** Delete an event. A 404 means it is already gone. */
  async deleteEvent(id: string): Promise<void> {
    try {
      await this.call('DELETE', `/me/events/${encodeURIComponent(id)}`);
    } catch (error) {
      if (error instanceof GraphError && error.status === 404) return;
      throw error;
    }
  }
}
