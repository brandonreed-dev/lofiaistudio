import { describe, expect, it, vi } from 'vitest';
import {
  GraphCalendarClient,
  GraphError,
  graphEventPayload,
  localToUtcIso,
  mapGraphEvent,
  type GraphEvent,
  type GraphFetch,
} from './graphCalendar';

/** A fake transport that records requests and replays canned responses. */
function fakeFetch(responses: Array<{ status?: number; body: unknown }>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl: GraphFetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift() ?? { status: 200, body: {} };
    const status = next.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof next.body === 'string' ? next.body : JSON.stringify(next.body)),
    } as Response;
  };
  return { calls, fetchImpl };
}

const event = (overrides: Partial<GraphEvent> = {}): GraphEvent => ({
  id: 'AAMkAGI2',
  subject: 'Team standup',
  start: { dateTime: '2026-10-15T09:00:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2026-10-15T09:30:00.0000000', timeZone: 'UTC' },
  isAllDay: false,
  ...overrides,
});

describe('mapGraphEvent', () => {
  it('converts a UTC window to the local day and minutes', () => {
    const mapped = mapGraphEvent(event());
    const start = new Date('2026-10-15T09:00:00.0000000Z');
    const end = new Date('2026-10-15T09:30:00.0000000Z');

    expect(mapped).toMatchObject({
      uid: 'AAMkAGI2',
      summary: 'Team standup',
      date: `${start.getFullYear()}-${`0${start.getMonth() + 1}`.slice(-2)}-${`0${start.getDate()}`.slice(-2)}`,
      startMinutes: start.getHours() * 60 + start.getMinutes(),
      endMinutes: end.getHours() * 60 + end.getMinutes(),
      allDay: false,
    });
  });

  it('prefers the iCalUId as the stable uid', () => {
    expect(mapGraphEvent(event({ iCalUId: 'stable@example.com' }))?.uid).toBe('stable@example.com');
  });

  it('maps an all-day event to the whole day without shifting the date', () => {
    expect(
      mapGraphEvent(
        event({
          isAllDay: true,
          start: { dateTime: '2026-10-15T00:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2026-10-16T00:00:00.0000000', timeZone: 'UTC' },
        }),
      ),
    ).toMatchObject({ date: '2026-10-15', startMinutes: 0, endMinutes: 1440, allDay: true });
  });

  it('defaults the subject and rejects an unparseable start', () => {
    expect(mapGraphEvent(event({ subject: '   ' }))?.summary).toBe('Untitled');
    expect(mapGraphEvent(event({ start: { dateTime: 'not-a-date' } }))).toBeNull();
  });
});

describe('graphEventPayload', () => {
  it('writes UTC wall-clock times', () => {
    const payload = graphEventPayload({ name: 'Focus', date: '2026-10-15', startMinutes: 540, endMinutes: 600 });

    expect(payload.subject).toBe('Focus');
    expect(payload.start).toEqual({
      dateTime: localToUtcIso('2026-10-15', 540).replace(/Z$/, ''),
      timeZone: 'UTC',
    });
    expect(payload.end).toEqual({
      dateTime: localToUtcIso('2026-10-15', 600).replace(/Z$/, ''),
      timeZone: 'UTC',
    });
  });

  it('includes a text body only when there are notes', () => {
    expect(graphEventPayload({ name: 'A', date: '2026-10-15', startMinutes: 0, endMinutes: 60 })).not.toHaveProperty(
      'body',
    );
    expect(
      graphEventPayload({ name: 'A', date: '2026-10-15', startMinutes: 0, endMinutes: 60, notes: 'Hello' }),
    ).toMatchObject({ body: { contentType: 'text', content: 'Hello' } });
  });
});

describe('GraphCalendarClient', () => {
  it('asks for UTC times and follows pagination', async () => {
    const { calls, fetchImpl } = fakeFetch([
      { body: { value: [event()], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skip=100' } },
      { body: { value: [event({ id: 'second' })] } },
    ]);
    const client = new GraphCalendarClient('token', fetchImpl);

    const events = await client.listEvents('2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z');

    expect(events).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.url).toBe('https://graph.microsoft.com/v1.0/me/calendarView?$skip=100');
    expect((calls[0]!.init.headers as Record<string, string>).Prefer).toBe('outlook.timezone="UTC"');
    expect(calls[0]!.url).toContain('startDateTime=2026-10-01T00%3A00%3A00Z');
  });

  it('creates, updates and deletes by id', async () => {
    const { calls, fetchImpl } = fakeFetch([
      { status: 201, body: { id: 'new-id', iCalUId: 'ical' } },
      { status: 200, body: {} },
      { status: 204, body: '' },
    ]);
    const client = new GraphCalendarClient('token', fetchImpl);

    expect(await client.createEvent({ subject: 'A' })).toEqual({ id: 'new-id', iCalUId: 'ical' });
    await client.updateEvent('new-id', { subject: 'B' });
    await client.deleteEvent('new-id');

    expect(calls.map((call) => call.init.method)).toEqual(['POST', 'PATCH', 'DELETE']);
    expect(calls[1]!.url).toContain('/me/events/new-id');
  });

  it('treats a missing event as already deleted', async () => {
    const { fetchImpl } = fakeFetch([{ status: 404, body: { error: { message: 'Not found' } } }]);

    await expect(new GraphCalendarClient('token', fetchImpl).deleteEvent('gone')).resolves.toBeUndefined();
  });

  it('explains a refused permission', async () => {
    const { fetchImpl } = fakeFetch([{ status: 403, body: { error: { message: 'Access is denied.' } } }]);

    await expect(new GraphCalendarClient('token', fetchImpl).listEvents('a', 'b')).rejects.toThrow(
      /Calendars\.ReadWrite/,
    );
  });

  it('raises an expired sign-in as a GraphError', async () => {
    const { fetchImpl } = fakeFetch([{ status: 401, body: {} }]);

    await expect(new GraphCalendarClient('token', fetchImpl).listEvents('a', 'b')).rejects.toBeInstanceOf(GraphError);
  });

  it('uses the global fetch by default', async () => {
    const stub = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"value":[]}' }) as Response);
    vi.stubGlobal('fetch', stub);
    try {
      await new GraphCalendarClient('token').listEvents('a', 'b');
      expect(stub).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
