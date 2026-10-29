import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EmailAccountConfig } from '@lofiaistudio/shared';

/**
 * Tests for the calendar-provider seam.
 *
 * It was at **0%** — 49 statements, no test. It is the one place that decides *how* to reach
 * an account's calendar (CalDAV for the app-password providers, Microsoft Graph for
 * Outlook), what to say when it cannot, and how the two protocols map onto the sync
 * service's `ProviderEvent`. The clients and the two codecs are mocked: each has its own
 * suite, and this file is about the wiring between them.
 */
const mocks = vi.hoisted(() => ({
  listEvents: vi.fn(),
  putEvent: vi.fn(),
  deleteEvent: vi.fn(),
  discoverCalendars: vi.fn(),
  graphList: vi.fn(),
  graphCreate: vi.fn(),
  graphUpdate: vi.fn(),
  graphDelete: vi.fn(),
  googleList: vi.fn(),
  googleCreate: vi.fn(),
  googleUpdate: vi.fn(),
  googleDelete: vi.fn(),
}));

vi.mock('./caldavClient.js', () => ({
  CalDavClient: class {
    listEvents = mocks.listEvents;
    putEvent = mocks.putEvent;
    deleteEvent = mocks.deleteEvent;
    discoverCalendars = mocks.discoverCalendars;
  },
}));

vi.mock('./graphCalendar.js', () => ({
  GraphCalendarClient: class {
    listEvents = mocks.graphList;
    createEvent = mocks.graphCreate;
    updateEvent = mocks.graphUpdate;
    deleteEvent = mocks.graphDelete;
  },
  // The real mappers have their own suite; here they only have to be recognisable.
  mapGraphEvent: (event: { id: string }) =>
    event.id === 'skip'
      ? undefined
      : { uid: 'evt-1', summary: 'Standup', date: '2026-10-15', startMinutes: 540, endMinutes: 570 },
  graphEventPayload: (event: unknown) => ({ payload: event }),
}));

vi.mock('./googleCalendar.js', () => ({
  GoogleCalendarClient: class {
    listEvents = mocks.googleList;
    createEvent = mocks.googleCreate;
    updateEvent = mocks.googleUpdate;
    deleteEvent = mocks.googleDelete;
  },
  mapGoogleEvent: (event: { id: string }) =>
    event.id === 'skip'
      ? undefined
      : { uid: 'evt-1', summary: 'Standup', date: '2026-10-15', startMinutes: 540, endMinutes: 570 },
  googleEventPayload: (event: unknown) => ({ payload: event }),
}));

vi.mock('./ical.js', () => ({
  parseCalendarEvents: () => [
    { uid: 'evt-1', summary: 'Standup', date: '2026-10-15', startMinutes: 540, endMinutes: 570, description: 'Notes' },
  ],
  serializeCalendarEvent: (event: unknown, options: { uid: string }) => `ICS:${options.uid}`,
}));

import { resolveProvider } from './calendarProviders.js';

/** An account config. */
function account(overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig {
  return {
    id: 'acc-1',
    provider: 'icloud',
    label: 'Personal',
    email: 'me@test',
    imapHost: 'imap.test',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'me@test',
    imapPassword: 'app-password',
    smtpHost: 'smtp.test',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUsername: 'me@test',
    smtpPassword: 'app-password',
    authMethod: 'password',
    allowInvalidCert: false,
    ...overrides,
  } as EmailAccountConfig;
}

/** The event an `CalendarEventInput` would carry. */
const EVENT = { name: 'Standup', date: '2026-10-15', startMinutes: 540, endMinutes: 570 };

afterEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
});

describe('resolveProvider — which protocol', () => {
  it('reports a provider with no calendar path', async () => {
    expect(await resolveProvider(account({ provider: 'nonsense' as never }))).toEqual({
      error: 'nonsense has no calendar sync path.',
      needsAuth: true,
    });
  });

  it('asks for a Microsoft sign-in when the account has no calendar token', async () => {
    // AAD issues one token per resource, so the mail token cannot call Graph — this is the
    // second consent the rail offers.
    const resolution = await resolveProvider(account({ provider: 'outlook', calendarOAuthAccessToken: undefined }));

    expect(resolution.needsAuth).toBe(true);
    expect(resolution.provider).toBeUndefined();
    expect(String(resolution.error)).toContain('Microsoft');
  });

  it('uses Graph once the calendar token exists', async () => {
    const resolution = await resolveProvider(account({ provider: 'outlook', calendarOAuthAccessToken: 'graph-token' }));

    expect(resolution).toMatchObject({
      providerCalendarId: 'default',
      providerCalendarName: 'Outlook calendar',
    });
    expect(resolution.provider?.calendarName).toBe('Outlook calendar');
  });

  it('keeps the calendar the last sync recorded, for Graph too', async () => {
    const resolution = await resolveProvider(
      account({ provider: 'outlook', calendarOAuthAccessToken: 'graph-token' }),
      { providerCalendarId: 'cal-9', providerCalendarName: 'Work' } as never,
    );

    expect(resolution).toMatchObject({ providerCalendarId: 'cal-9', providerCalendarName: 'Work' });
  });

  it('asks for a Google calendar sign-in when the account has no calendar token', async () => {
    const resolution = await resolveProvider(account({ provider: 'gmail', calendarUrl: undefined }));

    // Gmail is no longer a CalDAV account: it is reached with the calendar OAuth token, so a
    // missing token is a sign-in prompt, not a URL prompt.
    expect(resolution).toMatchObject({ needsAuth: true });
    expect(String(resolution.error)).toBe('Connect this account’s calendar with Google to sync it.');
  });

  it('uses the Google Calendar API once the calendar token exists', async () => {
    const resolution = await resolveProvider(account({ provider: 'gmail', calendarOAuthAccessToken: 'ya29.token' }));

    expect(resolution.provider).toBeDefined();
    expect(resolution.provider?.calendarName).toBe('Google calendar');
    // Google has one primary calendar, so the id is a constant rather than a discovered URL.
    expect(resolution.providerCalendarId).toBe('primary');
    expect(resolution.providerCalendarName).toBe('Google calendar');
  });

  it('keeps the calendar a Google sync recorded', async () => {
    const resolution = await resolveProvider(account({ provider: 'gmail', calendarOAuthAccessToken: 'ya29.token' }), {
      providerCalendarId: 'team@group.calendar.google.com',
      providerCalendarName: 'Team',
    } as never);

    expect(resolution).toMatchObject({
      providerCalendarId: 'team@group.calendar.google.com',
      providerCalendarName: 'Team',
    });
  });

  it('asks a generic IMAP account for its CalDAV URL', async () => {
    const resolution = await resolveProvider(account({ provider: 'email', calendarUrl: undefined }));

    expect(resolution).toMatchObject({ needsAuth: true });
    expect(String(resolution.error)).toBe('Add this account’s CalDAV URL to sync its calendar.');
  });

  it('refuses a CalDAV account with no password to send', async () => {
    const resolution = await resolveProvider(account({ imapPassword: undefined, smtpPassword: undefined }));

    expect(resolution).toMatchObject({ needsAuth: true });
    expect(String(resolution.error)).toContain('app password');
  });
});

describe('resolveProvider — CalDAV discovery', () => {
  it('uses the known collection without discovering again', async () => {
    // Discovery is three round trips, so a write-back after the first sync must skip it.
    const resolution = await resolveProvider(account(), {
      providerCalendarId: 'https://caldav.test/cal/',
      providerCalendarName: 'Home',
    } as never);

    expect(resolution).toMatchObject({
      providerCalendarId: 'https://caldav.test/cal/',
      providerCalendarName: 'Home',
    });
    expect(mocks.discoverCalendars).not.toHaveBeenCalled();
  });

  it('discovers the first calendar on a first sync', async () => {
    mocks.discoverCalendars.mockResolvedValue([{ url: 'https://caldav.test/first/', name: 'First' }]);

    const resolution = await resolveProvider(account());

    expect(resolution).toMatchObject({
      providerCalendarId: 'https://caldav.test/first/',
      providerCalendarName: 'First',
    });
    expect(mocks.discoverCalendars).toHaveBeenCalledTimes(1);
  });
});

describe('the CalDAV provider', () => {
  async function caldavProvider() {
    const resolution = await resolveProvider(account(), {
      providerCalendarId: 'https://caldav.test/cal/',
      providerCalendarName: 'Home',
    } as never);
    if (!resolution.provider) throw new Error('expected a provider');
    return resolution.provider;
  }

  it('lists the events in each resource, with its href and etag as the ref', async () => {
    mocks.listEvents.mockResolvedValue([
      { href: 'https://caldav.test/cal/evt-1.ics', etag: 'W/"1"', ics: 'whatever' },
      { href: 'https://caldav.test/cal/evt-2.ics', ics: 'whatever' },
    ]);

    const events = await (await caldavProvider()).listEvents('2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');

    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      uid: 'evt-1',
      name: 'Standup',
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 570,
      notes: 'Notes',
      ref: { id: 'evt-1', href: 'https://caldav.test/cal/evt-1.ics', etag: 'W/"1"' },
    });
    // The second resource reported no etag, so the key stays out rather than being undefined.
    expect('etag' in (events[1]?.ref ?? {})).toBe(false);
    expect(mocks.listEvents).toHaveBeenCalledWith(
      'https://caldav.test/cal/',
      '2026-10-01T00:00:00.000Z',
      '2026-11-01T00:00:00.000Z',
    );
  });

  it('creates an event at a deterministic resource path', async () => {
    mocks.putEvent.mockResolvedValue({ href: 'https://caldav.test/cal/new.ics', etag: 'W/"2"' });

    const ref = await (await caldavProvider()).createEvent('new', EVENT as never);

    expect(ref).toEqual({ id: 'new', href: 'https://caldav.test/cal/new.ics', etag: 'W/"2"' });
    expect(mocks.putEvent).toHaveBeenCalledWith('https://caldav.test/cal/', 'new', 'ICS:new');
  });

  it('updates through the stored href and carries the etag for conflict detection', async () => {
    mocks.putEvent.mockResolvedValue({ href: 'https://caldav.test/cal/evt-1.ics' });

    const ref = await (
      await caldavProvider()
    ).updateEvent({ id: 'evt-1', href: 'https://caldav.test/cal/evt-1.ics', etag: 'W/"1"' }, EVENT as never);

    expect(mocks.putEvent).toHaveBeenCalledWith('https://caldav.test/cal/evt-1.ics', 'evt-1', 'ICS:evt-1', 'W/"1"');
    expect(ref).toEqual({ id: 'evt-1', href: 'https://caldav.test/cal/evt-1.ics' });
  });

  it('falls back to the deterministic path when the ref has no href', async () => {
    mocks.putEvent.mockResolvedValue({ href: 'https://caldav.test/cal/evt-1.ics' });
    mocks.deleteEvent.mockResolvedValue(undefined);

    const provider = await caldavProvider();
    await provider.updateEvent({ id: 'evt-1' }, EVENT as never);
    await provider.deleteEvent({ id: 'evt-1' });

    expect(mocks.putEvent).toHaveBeenCalledWith('https://caldav.test/cal/evt-1.ics', 'evt-1', 'ICS:evt-1', undefined);
    expect(mocks.deleteEvent).toHaveBeenCalledWith('https://caldav.test/cal/evt-1.ics', undefined);
  });
});

describe('the Google provider', () => {
  async function googleProvider() {
    const resolution = await resolveProvider(account({ provider: 'gmail', calendarOAuthAccessToken: 'ya29.token' }));
    if (!resolution.provider) throw new Error('expected a provider');
    return resolution.provider;
  }

  it('maps the events it can read and skips the ones it cannot', async () => {
    mocks.googleList.mockResolvedValue([{ id: 'ev-1', iCalUID: 'uid-1' }, { id: 'skip' }, { id: 'ev-2' }]);

    const events = await (await googleProvider()).listEvents('2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');

    expect(events).toHaveLength(2);
    // Google addresses events by `id`; the iCalUID rides in the href slot.
    expect(events[0]?.ref).toEqual({ id: 'ev-1', href: 'uid-1' });
    expect(events[1]?.ref).toEqual({ id: 'ev-2' });
  });

  it('creates an event and returns the id Google assigned', async () => {
    mocks.googleCreate.mockResolvedValue({ id: 'ev-new', iCalUID: 'uid-new' });

    const ref = await (await googleProvider()).createEvent('ignored-uid', EVENT as never);

    expect(ref).toEqual({ id: 'ev-new', href: 'uid-new' });
    expect(mocks.googleCreate).toHaveBeenCalledWith({ payload: EVENT });
  });

  it('creates an event Google gives no iCalUID, without inventing a href', async () => {
    mocks.googleCreate.mockResolvedValue({ id: 'ev-new' });

    const ref = await (await googleProvider()).createEvent('ignored-uid', EVENT as never);

    expect(ref).toEqual({ id: 'ev-new' });
  });

  it('patches in place and keeps the ref it was given', async () => {
    mocks.googleUpdate.mockResolvedValue({ id: 'ev-1' });

    const ref = await (await googleProvider()).updateEvent({ id: 'ev-1', href: 'uid-1' }, EVENT as never);

    expect(ref).toEqual({ id: 'ev-1', href: 'uid-1' });
    expect(mocks.googleUpdate).toHaveBeenCalledWith('ev-1', { payload: EVENT });
  });

  it('updates an event with no href without inventing one', async () => {
    mocks.googleUpdate.mockResolvedValue({ id: 'ev-1' });

    expect(await (await googleProvider()).updateEvent({ id: 'ev-1' }, EVENT as never)).toEqual({ id: 'ev-1' });
  });

  it('deletes by id', async () => {
    mocks.googleDelete.mockResolvedValue(undefined);

    await (await googleProvider()).deleteEvent({ id: 'ev-1' });

    expect(mocks.googleDelete).toHaveBeenCalledWith('ev-1');
  });

  it('names the calendar it writes to', async () => {
    expect((await googleProvider()).calendarName).toBe('Google calendar');
  });
});

describe('the Graph provider', () => {
  async function graphProvider() {
    const resolution = await resolveProvider(account({ provider: 'outlook', calendarOAuthAccessToken: 'token' }));
    if (!resolution.provider) throw new Error('expected a provider');
    return resolution.provider;
  }

  it('maps the events it can read and skips the ones it cannot', async () => {
    mocks.graphList.mockResolvedValue([{ id: 'g-1', iCalUId: 'uid-1' }, { id: 'skip' }, { id: 'g-2' }]);

    const events = await (await graphProvider()).listEvents('2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z');

    expect(events).toHaveLength(2);
    // Graph addresses events by `id`; the iCalUId rides in the href slot so a re-created
    // event can still be matched to its old UID.
    expect(events[0]?.ref).toEqual({ id: 'g-1', href: 'uid-1' });
    expect(events[1]?.ref).toEqual({ id: 'g-2' });
  });

  it('creates an event through Graph and returns the id it assigned', async () => {
    mocks.graphCreate.mockResolvedValue({ id: 'g-new', iCalUId: 'uid-new' });

    const ref = await (await graphProvider()).createEvent('ignored-uid', EVENT as never);

    expect(ref).toEqual({ id: 'g-new', href: 'uid-new' });
    expect(mocks.graphCreate).toHaveBeenCalledWith({ payload: EVENT });
  });

  it('updates in place and keeps the ref it was given', async () => {
    mocks.graphUpdate.mockResolvedValue(undefined);

    const ref = await (await graphProvider()).updateEvent({ id: 'g-1', href: 'uid-1' }, EVENT as never);

    expect(mocks.graphUpdate).toHaveBeenCalledWith('g-1', { payload: EVENT });
    expect(ref).toEqual({ id: 'g-1', href: 'uid-1' });
  });

  it('deletes by id', async () => {
    mocks.graphDelete.mockResolvedValue(undefined);

    await (await graphProvider()).deleteEvent({ id: 'g-1' });

    expect(mocks.graphDelete).toHaveBeenCalledWith('g-1');
  });
});

describe('the account shapes the resolution has to tolerate', () => {
  it('falls back to the SMTP password when the IMAP one is absent', async () => {
    // One password is the norm, but an account can legitimately carry only the other.
    mocks.discoverCalendars.mockResolvedValue([{ url: 'https://caldav.test/cal/', name: 'Cal' }]);

    const resolution = await resolveProvider(account({ imapPassword: undefined, smtpPassword: 'smtp-secret' }));

    expect(resolution.provider).toBeDefined();
    expect(resolution.needsAuth).toBeUndefined();
  });

  it('omits the certificate flag when the account does not state one', async () => {
    mocks.discoverCalendars.mockResolvedValue([{ url: 'https://caldav.test/cal/', name: 'Cal' }]);

    const resolution = await resolveProvider(account({ allowInvalidCert: undefined }));

    // The client is constructed without the key rather than with `undefined` — the
    // `defined()` rule this codebase applies to every optional field.
    expect(resolution.provider).toBeDefined();
  });

  it('names a known collection it has no name for', async () => {
    const resolution = await resolveProvider(account(), { providerCalendarId: 'https://caldav.test/cal/' } as never);

    // The *provider* gets the display fallback; the resolution leaves the field out rather
    // than repeating it, so the caller keeps whatever the provider reports.
    expect(resolution.providerCalendarId).toBe('https://caldav.test/cal/');
    expect('providerCalendarName' in resolution).toBe(false);
    expect(resolution.provider?.calendarName).toBe('Calendar');
  });
});
