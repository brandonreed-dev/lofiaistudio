import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';

/**
 * A small CalDAV (RFC 4791) client.
 *
 * Written against `node:https` rather than `fetch` for one reason: an account
 * with `allowInvalidCert` (a self-hosted server with a self-signed certificate)
 * must be able to sync its calendar too, and the TLS option is only reachable
 * through the low-level request API.
 *
 * The XML handling is deliberately minimal — a namespaced-tag extractor rather
 * than a parser dependency — because only four shapes are ever read:
 * `response/href`, `getetag`, `calendar-data` and the calendar-home-set.
 */

export interface CalDavCredentials {
  /** Server root, e.g. `https://caldav.icloud.com`. */
  baseUrl: string;
  username: string;
  password: string;
  allowInvalidCert?: boolean;
}

export class CalDavError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'CalDavError';
  }
}

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

interface RawResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

/** One HTTP request, following redirects (well-known URLs redirect). */
async function send(
  url: string,
  options: { method: string; headers: Record<string, string>; body?: string; rejectUnauthorized: boolean },
  redirects = 0,
): Promise<RawResponse> {
  const parsed = new URL(url);
  const isHttps = parsed.protocol === 'https:';
  const request = isHttps ? httpsRequest : httpRequest;

  const response = await new Promise<RawResponse>((resolve, reject) => {
    const outgoing = request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method,
        headers: options.headers,
        ...(isHttps ? { rejectUnauthorized: options.rejectUnauthorized } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    outgoing.setTimeout(REQUEST_TIMEOUT_MS, () => outgoing.destroy(new CalDavError('The calendar server timed out.')));
    outgoing.on('error', (error: Error) => reject(new CalDavError(error.message)));
    if (options.body) outgoing.write(options.body);
    outgoing.end();
  });

  const location = response.headers.location;
  if (location && [301, 302, 303, 307, 308].includes(response.status)) {
    if (redirects >= MAX_REDIRECTS) throw new CalDavError('Too many redirects from the calendar server.');
    return send(new URL(location, url).toString(), options, redirects + 1);
  }
  return response;
}

// ── Minimal namespaced XML reading ────────────────────────────────────────────

/** Drop namespace prefixes so `D:href` and `href` are read the same way. */
function normalizeXml(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z0-9_.-]+:/g, '<$1');
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** The inner XML of every `<tag>` block. */
function blocks(xml: string, tag: string): string[] {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi');
  return [...xml.matchAll(pattern)].map((match) => match[1] ?? '');
}

/** The text of the first `<tag>` block. */
function text(xml: string, tag: string): string | undefined {
  const block = blocks(xml, tag)[0];
  return block === undefined ? undefined : decodeXml(block.trim());
}

export interface MultiStatusEntry {
  href: string;
  etag?: string;
  /** The raw iCalendar payload, when the response carried one. */
  calendarData?: string;
  isCalendar: boolean;
  supportsEvents: boolean;
  displayName?: string;
}

/**
 * Read a `207 Multi-Status` body.
 *
 * Only `propstat` blocks whose status is 2xx are trusted, so a property the
 * server refused (403) is reported as absent rather than read as empty.
 */
export function parseMultiStatus(xml: string): MultiStatusEntry[] {
  const normalized = normalizeXml(xml);
  return blocks(normalized, 'response')
    .map((response) => {
      const propstats = blocks(response, 'propstat');
      const ok = propstats.find((propstat) => /<status[^>]*>\s*HTTP\/[\d.]+\s+2\d\d/.test(propstat));
      // A server that declares no status at all (rare) still gets its properties
      // read; one that explicitly refused them (403) must not, or a refused
      // property would look like an empty one.
      const declaresStatus = propstats.some((propstat) => /<status/i.test(propstat));
      const prop = ok ?? (declaresStatus ? '' : (propstats[0] ?? response));
      const href = text(response, 'href') ?? '';
      if (!href) return null;
      const entry: MultiStatusEntry = {
        href,
        isCalendar: /<calendar\s*\/>|<calendar\s*>/.test(prop),
        supportsEvents: /<comp[^>]*name="VEVENT"/i.test(prop),
      };
      const etag = text(prop, 'getetag');
      const calendarData = text(prop, 'calendar-data');
      const displayName = text(prop, 'displayname');
      if (etag) entry.etag = etag;
      if (calendarData) entry.calendarData = calendarData;
      if (displayName) entry.displayName = displayName;
      return entry;
    })
    .filter((entry): entry is MultiStatusEntry => entry !== null);
}

/** The href inside a wrapper element, e.g. `<current-user-principal><href>…`. */
export function hrefIn(xml: string, outerTag: string): string | undefined {
  const normalized = normalizeXml(xml);
  for (const propstat of blocks(normalized, 'propstat')) {
    const inner = blocks(propstat, outerTag)[0];
    if (inner === undefined) continue;
    const href = text(inner, 'href');
    if (href) return href;
  }
  return undefined;
}

export interface CalDavCalendar {
  /** Absolute collection URL, used for REPORT and PUT. */
  url: string;
  name: string;
}

export interface CalDavResource {
  /** Absolute resource URL, used to update or delete the event. */
  href: string;
  etag?: string;
  ics: string;
}

const XML_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8' };

const PRINCIPAL_BODY =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>';

const HOME_BODY =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><c:calendar-home-set/></d:prop></d:propfind>';

const CALENDARS_BODY =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
  '<d:prop><d:resourcetype/><d:displayname/><c:supported-calendar-component-set/></d:prop></d:propfind>';

/** A `calendar-query` limited to a time range. */
export function eventQueryBody(startUtc: string, endUtc: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
    '<d:prop><d:getetag/><c:calendar-data/></d:prop>' +
    '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">' +
    `<c:time-range start="${startUtc}" end="${endUtc}"/>` +
    '</c:comp-filter></c:comp-filter></c:filter></c:calendar-query>'
  );
}

/** Turn a non-2xx response into something the account row can show. */
function describeFailure(method: string, response: RawResponse): string {
  const snippet = response.body
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  const detail = snippet ? ` — ${snippet}` : '';
  switch (response.status) {
    case 401:
      return 'The calendar server refused the sign-in. Check the account’s app password.';
    case 403:
      return `The calendar server denied the ${method} request.${detail}`;
    case 404:
      return 'The calendar was not found on the server.';
    case 412:
      return 'The event changed on the server since it was last synced.';
    default:
      return `The calendar server returned HTTP ${response.status} for ${method}.${detail}`;
  }
}

export class CalDavClient {
  constructor(private readonly credentials: CalDavCredentials) {}

  private get authHeader(): string {
    const raw = `${this.credentials.username}:${this.credentials.password}`;
    return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
  }

  private absolute(href: string): string {
    return new URL(href, this.credentials.baseUrl).toString();
  }

  /** One authenticated request; `ok` lists the statuses the caller accepts. */
  private async call(
    method: string,
    url: string,
    options: { body?: string; headers?: Record<string, string>; ok?: number[] } = {},
  ): Promise<RawResponse> {
    const accepted = options.ok ?? [200, 201, 204, 207];
    const response = await send(url, {
      method,
      headers: {
        Authorization: this.authHeader,
        'User-Agent': 'LoFi-AI-Studio/1.0',
        ...(options.body === undefined ? {} : { 'Content-Type': 'text/calendar; charset=utf-8' }),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: options.body }),
      rejectUnauthorized: !this.credentials.allowInvalidCert,
    });
    if (!accepted.includes(response.status)) {
      throw new CalDavError(describeFailure(method, response), response.status);
    }
    return response;
  }

  /**
   * The account's principal URL.
   *
   * `/.well-known/caldav` is the standard entry point, but a self-hosted server
   * may serve CalDAV straight from its root, so both are tried before giving up.
   */
  private async findPrincipal(): Promise<string> {
    for (const url of [this.absolute('/.well-known/caldav'), this.credentials.baseUrl]) {
      try {
        const response = await this.call('PROPFIND', url, {
          body: PRINCIPAL_BODY,
          headers: { Depth: '0', ...XML_HEADERS },
          ok: [207],
        });
        const href = hrefIn(response.body, 'current-user-principal');
        if (href) return this.absolute(href);
      } catch (error) {
        // A refused sign-in is final; anything else falls through to the next URL.
        if (error instanceof CalDavError && error.status === 401) throw error;
      }
    }
    throw new CalDavError('Could not find the calendar principal. Check the server URL.');
  }

  /** The calendar collection that holds this account's calendars. */
  private async findCalendarHome(principal: string): Promise<string> {
    const response = await this.call('PROPFIND', principal, {
      body: HOME_BODY,
      headers: { Depth: '0', ...XML_HEADERS },
      ok: [207],
    });
    const href = hrefIn(response.body, 'calendar-home-set');
    return href ? this.absolute(href) : principal;
  }

  /** Every calendar collection under a home that can hold events. */
  private async listCalendars(home: string): Promise<CalDavCalendar[]> {
    const response = await this.call('PROPFIND', home, {
      body: CALENDARS_BODY,
      headers: { Depth: '1', ...XML_HEADERS },
      ok: [207],
    });
    return parseMultiStatus(response.body)
      .filter((entry) => entry.isCalendar && entry.supportsEvents)
      .map((entry) => ({ url: this.absolute(entry.href), name: entry.displayName ?? 'Calendar' }));
  }

  /** Discover the calendars this account can read events from. */
  async discoverCalendars(): Promise<CalDavCalendar[]> {
    const principal = await this.findPrincipal();
    const home = await this.findCalendarHome(principal);
    const calendars = await this.listCalendars(home);
    if (calendars.length === 0) {
      throw new CalDavError('No calendar that holds events was found on the server.');
    }
    return calendars;
  }

  /** Every event resource in a calendar inside a UTC time range. */
  async listEvents(calendarUrl: string, startUtc: string, endUtc: string): Promise<CalDavResource[]> {
    const response = await this.call('REPORT', calendarUrl, {
      body: eventQueryBody(startUtc, endUtc),
      headers: { Depth: '1', ...XML_HEADERS },
      ok: [207],
    });
    return parseMultiStatus(response.body)
      .filter((entry) => Boolean(entry.calendarData))
      .map((entry) => ({
        href: this.absolute(entry.href),
        ...(entry.etag ? { etag: entry.etag } : {}),
        ics: entry.calendarData!,
      }));
  }

  /**
   * Create or replace one event.
   *
   * `If-None-Match: *` makes a create fail rather than overwrite when the server
   * already holds that UID; an update sends `If-Match`, so a concurrent edit is
   * refused with a 412 instead of being silently clobbered.
   */
  async putEvent(
    calendarUrl: string,
    uid: string,
    ics: string,
    etag?: string,
  ): Promise<{ href: string; etag?: string }> {
    const href = `${calendarUrl.replace(/\/$/, '')}/${encodeURIComponent(uid)}.ics`;
    const response = await this.call('PUT', href, {
      body: ics,
      headers: etag ? { 'If-Match': etag } : { 'If-None-Match': '*' },
      ok: [200, 201, 204],
    });
    const nextEtag = response.headers.etag;
    return { href, ...(typeof nextEtag === 'string' ? { etag: nextEtag } : {}) };
  }

  /** Delete one event resource. A 404 means it is already gone. */
  async deleteEvent(href: string, etag?: string): Promise<void> {
    await this.call('DELETE', href, {
      ...(etag ? { headers: { 'If-Match': etag } } : {}),
      ok: [200, 204, 404],
    });
  }
}
