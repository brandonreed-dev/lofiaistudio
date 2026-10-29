import { describe, expect, it, vi } from 'vitest';
import {
  GoogleCalendarClient,
  GoogleCalendarError,
  googleEventPayload,
  localToRfc3339,
  mapGoogleEvent,
} from './googleCalendar.js';

/**
 * The Google Calendar client.
 *
 * The mapping is where the interesting rules live: Google returns timed events as RFC3339 instants
 * **with an offset**, and all-day events as a bare date. Reading a date as an instant (or the other
 * way round) moves an event a day for anyone east or west of UTC.
 */
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('localToRfc3339', () => {
  it('turns a local day + minutes into the instant Google expects', () => {
    const iso = localToRfc3339('2026-10-15', 9 * 60 + 30);

    // Whatever the machine's zone, the instant is that wall clock.
    expect(new Date(iso).getHours()).toBe(9);
    expect(new Date(iso).getMinutes()).toBe(30);
  });
});

describe('mapGoogleEvent', () => {
  it('reads a timed event through its offset', () => {
    const mapped = mapGoogleEvent({
      id: 'ev-1',
      iCalUID: 'uid-1@google.com',
      summary: 'Standup',
      start: { dateTime: '2026-10-15T09:30:00+02:00' },
      end: { dateTime: '2026-10-15T10:00:00+02:00' },
    });

    expect(mapped).toMatchObject({ uid: 'uid-1@google.com', summary: 'Standup', allDay: false });
    // The app stores local day + minutes, so the same instant lands at the same local time.
    expect(mapped?.startMinutes).toBe(new Date('2026-10-15T09:30:00+02:00').getHours() * 60 + 30);
    expect(mapped?.endMinutes).toBeGreaterThan(mapped!.startMinutes);
  });

  it('takes an all-day event’s date verbatim and covers the whole day', () => {
    const mapped = mapGoogleEvent({
      id: 'ev-2',
      summary: 'Holiday',
      start: { date: '2026-10-16' },
      end: { date: '2026-10-17' },
    });

    expect(mapped).toMatchObject({ uid: 'ev-2', date: '2026-10-16', startMinutes: 0, endMinutes: 1440, allDay: true });
  });

  it('titles an untitled event rather than leaving it blank', () => {
    const mapped = mapGoogleEvent({ id: 'ev-3', summary: '  ', start: { date: '2026-10-16' }, end: {} });
    expect(mapped?.summary).toBe('Untitled');
  });

  it('runs a cross-midnight event to the end of its start day', () => {
    const mapped = mapGoogleEvent({
      id: 'ev-4',
      summary: 'Night shift',
      start: { dateTime: '2026-10-15T23:00:00Z' },
      end: { dateTime: '2026-10-16T07:00:00Z' },
    });

    // The grid draws one day at a time, so an event that spills over ends at midnight.
    expect(mapped?.endMinutes).toBe(1440);
  });

  it('gives a zero-length event enough height to be visible', () => {
    const mapped = mapGoogleEvent({
      id: 'ev-5',
      summary: 'Ping',
      start: { dateTime: '2026-10-15T09:00:00Z' },
      end: { dateTime: '2026-10-15T09:00:00Z' },
    });

    expect(mapped!.endMinutes).toBe(mapped!.startMinutes + 15);
  });

  it('refuses an event with no usable start', () => {
    expect(mapGoogleEvent({ id: 'ev-6', start: {}, end: {} })).toBeNull();
    expect(mapGoogleEvent({ id: 'ev-7', start: { dateTime: 'not a date' }, end: {} })).toBeNull();
  });
});

describe('googleEventPayload', () => {
  it('sends the description only when there is one', () => {
    const withNotes = googleEventPayload({
      name: 'Sync',
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 600,
      notes: 'agenda',
    });
    expect(withNotes).toMatchObject({ summary: 'Sync', description: 'agenda' });
    expect(withNotes.start).toHaveProperty('dateTime');

    const without = googleEventPayload({ name: 'Sync', date: '2026-10-15', startMinutes: 540, endMinutes: 600 });
    expect(without).not.toHaveProperty('description');
  });
});

describe('GoogleCalendarClient', () => {
  /** A client whose transport is scripted per call. */
  function clientWith(responses: Array<Response | (() => Response)>) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (!next) throw new Error('unscripted call');
      return typeof next === 'function' ? next() : next;
    });
    return { client: new GoogleCalendarClient('token-1', fetchImpl as never), calls };
  }

  it('lists a window with single events expanded, and follows the page token', async () => {
    const { client, calls } = clientWith([
      response({ items: [{ id: 'a', start: { date: '2026-10-15' }, end: {} }], nextPageToken: 'p2' }),
      response({ items: [{ id: 'b', start: { date: '2026-10-16' }, end: {} }] }),
    ]);

    const events = await client.listEvents('2026-10-15T00:00:00Z', '2026-10-22T00:00:00Z');

    expect(events.map((event) => event.id)).toEqual(['a', 'b']);
    const first = calls[0]!.url;
    expect(first).toContain('singleEvents=true');
    expect(first).toContain('orderBy=startTime');
    expect(first).toContain('timeMin=2026-10-15T00%3A00%3A00Z');
    // The second page carries the cursor the first one handed back.
    expect(calls[1]!.url).toContain('pageToken=p2');
  });

  it('authenticates every call with the bearer token, and creates with POST', async () => {
    const { client, calls } = clientWith([response({ id: 'new', start: { date: '2026-10-15' }, end: {} })]);

    const created = await client.createEvent({ summary: 'Sync' });

    expect(created.id).toBe('new');
    expect(calls[0]!.url).toContain('/calendars/primary/events');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer token-1');
  });

  it('patches an event so only the fields sent change', async () => {
    const { client, calls } = clientWith([response({ id: 'ev-1', start: { date: '2026-10-15' }, end: {} })]);

    await client.updateEvent('ev-1', { summary: 'Renamed' });

    expect(calls[0]!.init.method).toBe('PATCH');
    expect(calls[0]!.url).toContain('/events/ev-1');
  });

  it('deletes an event, and tolerates an empty 204 body', async () => {
    const { client, calls } = clientWith([new Response(null, { status: 204 })]);

    await expect(client.deleteEvent('ev-1')).resolves.toBeUndefined();
    expect(calls[0]!.init.method).toBe('DELETE');
  });

  it('turns each failure status into advice the account row can show', async () => {
    const cases: Array<[status: number, expected: RegExp]> = [
      [401, /sign-in expired/i],
      [403, /calendar scope/i],
      [404, /no longer exists/i],
      [410, /no longer exists/i],
      [412, /changed on the server/i],
      [500, /HTTP 500/],
    ];

    for (const [status, expected] of cases) {
      const { client } = clientWith([response({ error: { message: 'detail' } }, status)]);
      await expect(client.listEvents('a', 'b')).rejects.toThrow(expected);
    }
  });

  it('names the failure class, so callers can tell it from a network error', async () => {
    const { client } = clientWith([response({ error: { message: 'nope' } }, 500)]);

    await expect(client.listEvents('a', 'b')).rejects.toBeInstanceOf(GoogleCalendarError);
  });
});
