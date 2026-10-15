import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CalDavClient, CalDavError, eventQueryBody, hrefIn, parseMultiStatus } from './caldavClient';

/**
 * The CalDAV client is tested against a real local HTTP server rather than a
 * stubbed transport: the interesting behaviour is the wire contract — discovery
 * depth, the REPORT body, `If-Match`/`If-None-Match` on writes — and a fake would
 * not exercise it.
 */

interface Seen {
  method: string;
  url: string;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

let server: Server;
let base: string;
const seen: Seen[] = [];
/** Set by a test to make every request answer 401. */
let refuseAuth = false;

function multistatus(...responses: string[]): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
    responses.join('') +
    '</d:multistatus>'
  );
}

function response(href: string, inner: string, status = 'HTTP/1.1 200 OK'): string {
  return (
    `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${inner}</d:prop>` +
    `<d:status>${status}</d:status></d:propstat></d:response>`
  );
}

const EVENT_ICS =
  'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:uid1\nSUMMARY:Standup\n' +
  'DTSTART:20261015T090000\nDTEND:20261015T093000\nEND:VEVENT\nEND:VCALENDAR\n';

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method ?? '', url: req.url ?? '', body, headers: req.headers });
      if (refuseAuth) {
        res.writeHead(401, { 'Content-Type': 'text/plain' }).end('Unauthorized');
        return;
      }

      const url = req.url ?? '';
      if (req.method === 'PROPFIND' && url.startsWith('/.well-known/caldav')) {
        res
          .writeHead(207, { 'Content-Type': 'application/xml' })
          .end(
            multistatus(
              response(
                '/principals/user/',
                '<d:current-user-principal><d:href>/principals/user/</d:href></d:current-user-principal>',
              ),
            ),
          );
        return;
      }
      if (req.method === 'PROPFIND' && url === '/principals/user/') {
        res
          .writeHead(207, { 'Content-Type': 'application/xml' })
          .end(
            multistatus(
              response(
                '/principals/user/',
                '<c:calendar-home-set><d:href>/calendars/user/</d:href></c:calendar-home-set>',
              ),
            ),
          );
        return;
      }
      if (req.method === 'PROPFIND' && url === '/calendars/user/') {
        res
          .writeHead(207, { 'Content-Type': 'application/xml' })
          .end(
            multistatus(
              response('/calendars/user/', '<d:resourcetype><d:collection/></d:resourcetype>'),
              response(
                '/calendars/user/work/',
                '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>' +
                  '<d:displayname>Work</d:displayname>' +
                  '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>',
              ),
              response(
                '/calendars/user/notes/',
                '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>' +
                  '<d:displayname>Notes</d:displayname>' +
                  '<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>',
              ),
            ),
          );
        return;
      }
      if (req.method === 'REPORT') {
        res
          .writeHead(207, { 'Content-Type': 'application/xml' })
          .end(
            multistatus(
              response(
                '/calendars/user/work/uid1.ics',
                '<d:getetag>"etag-1"</d:getetag>' + `<c:calendar-data>${EVENT_ICS}</c:calendar-data>`,
              ),
            ),
          );
        return;
      }
      if (req.method === 'PUT') {
        res.writeHead(201, { 'Content-Type': 'text/calendar', ETag: '"etag-2"' }).end('');
        return;
      }
      if (req.method === 'DELETE') {
        res.writeHead(204).end('');
        return;
      }
      res.writeHead(404).end('not found');
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen.length = 0;
  refuseAuth = false;
});

const client = () => new CalDavClient({ baseUrl: base, username: 'brandon@example.com', password: 'app-password' });

describe('XML reading', () => {
  it('normalizes namespace prefixes', () => {
    const entries = parseMultiStatus(
      multistatus(
        response(
          '/calendars/user/work/',
          '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Work</d:displayname>',
        ),
      ),
    );

    expect(entries[0]).toMatchObject({ href: '/calendars/user/work/', isCalendar: true, displayName: 'Work' });
  });

  it('ignores a property the server refused', () => {
    const entries = parseMultiStatus(
      multistatus(response('/x/', '<d:displayname>Nope</d:displayname>', 'HTTP/1.1 403 Forbidden')),
    );

    expect(entries[0]!.displayName).toBeUndefined();
  });

  it('reads a href out of a wrapper element', () => {
    const xml = multistatus(
      response('/p/', '<d:current-user-principal><d:href>/principals/user/</d:href></d:current-user-principal>'),
    );

    expect(hrefIn(xml, 'current-user-principal')).toBe('/principals/user/');
  });

  it('builds a time-range query', () => {
    const body = eventQueryBody('20260101T000000Z', '20260401T000000Z');

    expect(body).toContain('<c:time-range start="20260101T000000Z" end="20260401T000000Z"/>');
    expect(body).toContain('name="VEVENT"');
  });
});

describe('CalDavClient', () => {
  it('discovers the calendars that hold events', async () => {
    const calendars = await client().discoverCalendars();

    // The VTODO-only collection is filtered out.
    expect(calendars).toEqual([{ url: `${base}/calendars/user/work/`, name: 'Work' }]);
    // Depth 1 on the home is what lists the collections.
    expect(seen.find((request) => request.url === '/calendars/user/')?.headers.depth).toBe('1');
  });

  it('authenticates with basic auth', async () => {
    await client().discoverCalendars();

    const expected = `Basic ${Buffer.from('brandon@example.com:app-password').toString('base64')}`;
    expect(seen[0]!.headers.authorization).toBe(expected);
  });

  it('lists events with their etag and payload', async () => {
    const events = await client().listEvents(`${base}/calendars/user/work/`, '20260101T000000Z', '20260401T000000Z');

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ href: `${base}/calendars/user/work/uid1.ics`, etag: '"etag-1"' });
    expect(events[0]!.ics).toContain('UID:uid1');
    expect(seen.find((request) => request.method === 'REPORT')?.body).toContain('calendar-query');
  });

  it('creates with If-None-Match and updates with If-Match', async () => {
    const caldav = client();

    const created = await caldav.putEvent(`${base}/calendars/user/work/`, 'uid 1', 'BEGIN:VCALENDAR\nEND:VCALENDAR\n');
    expect(seen.at(-1)!.headers['if-none-match']).toBe('*');
    // The UID is escaped into the resource path.
    expect(created.href).toBe(`${base}/calendars/user/work/uid%201.ics`);
    expect(created.etag).toBe('"etag-2"');

    await caldav.putEvent(`${base}/calendars/user/work/`, 'uid1', 'BEGIN:VCALENDAR\nEND:VCALENDAR\n', '"etag-1"');
    expect(seen.at(-1)!.headers['if-match']).toBe('"etag-1"');
  });

  it('deletes with If-Match', async () => {
    await client().deleteEvent(`${base}/calendars/user/work/uid1.ics`, '"etag-1"');

    expect(seen.at(-1)!.method).toBe('DELETE');
    expect(seen.at(-1)!.headers['if-match']).toBe('"etag-1"');
  });

  it('reports a refused sign-in actionably', async () => {
    refuseAuth = true;

    await expect(client().discoverCalendars()).rejects.toThrow(/app password/i);
  });

  it('wraps a transport failure as a CalDavError', async () => {
    const offline = new CalDavClient({ baseUrl: 'http://127.0.0.1:1', username: 'a', password: 'b' });

    await expect(offline.discoverCalendars()).rejects.toBeInstanceOf(CalDavError);
  });
});
