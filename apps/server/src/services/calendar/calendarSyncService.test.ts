import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CalendarEvent, EmailAccountConfig } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import type { ProviderEvent } from './calendarSyncPlan.js';
import type { ProviderResolution } from './calendarProviders.js';

/**
 * The sync service's orchestration: what it writes locally, what it pushes, and
 * what it records when the provider refuses. The reconciliation *rule* is covered
 * by `calendarSyncPlan.test.ts`; this file is the I/O around it, so the provider
 * is a fake and the store is a throwaway config dir.
 */
let CalendarSyncService: typeof import('./calendarSyncService.js').CalendarSyncService;
let repos: typeof import('../repositories/index.js');
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-calendar-sync-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ CalendarSyncService } = await import('./calendarSyncService.js'));
  repos = await import('../repositories/index.js');
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

const ACCOUNT_ID = 'acc-1';

function account(overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig {
  return {
    id: ACCOUNT_ID,
    provider: 'icloud',
    label: 'iCloud',
    email: 'brandon@example.com',
    imapHost: 'imap.mail.me.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'brandon@example.com',
    imapPassword: 'app-password',
    smtpHost: 'smtp.mail.me.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
    smtpUsername: 'brandon@example.com',
    smtpPassword: 'app-password',
    syncEnabled: true,
    syncIntervalMinutes: 15,
    status: 'connected',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A provider backed by an in-memory list, recording what it was asked to do. */
function fakeProvider(initial: ProviderEvent[] = []) {
  const events = [...initial];
  const calls: string[] = [];
  return {
    events,
    calls,
    provider: {
      calendarName: 'Work',
      listEvents: async () => {
        calls.push('list');
        return events;
      },
      createEvent: async (uid: string, event: { name: string }) => {
        calls.push(`create:${event.name}`);
        return { id: uid, href: `https://cal.example.com/${uid}.ics`, etag: '"new"' };
      },
      updateEvent: async (ref: { id: string }, event: { name: string }) => {
        calls.push(`update:${event.name}`);
        return { id: ref.id, etag: '"updated"' };
      },
      deleteEvent: async (ref: { id: string }) => {
        calls.push(`delete:${ref.id}`);
      },
    },
  };
}

const remoteEvent = (overrides: Partial<ProviderEvent> = {}): ProviderEvent => ({
  uid: 'uid1',
  name: 'Standup',
  date: '2026-10-15',
  startMinutes: 540,
  endMinutes: 570,
  ref: { id: 'uid1', href: 'https://cal.example.com/uid1.ics', etag: '"etag-1"' },
  ...overrides,
});

/** A service whose provider is fixed, so no network is involved. */
function serviceWith(resolution: ProviderResolution) {
  return new CalendarSyncService(async () => resolution);
}

const eventsFor = (accountId: string): CalendarEvent[] =>
  repos.calendarEventRepository.list().filter((event) => event.sourceAccountId === accountId);

function localEvent(overrides: Partial<CalendarEvent> & { id: string }): CalendarEvent {
  return {
    name: 'Focus block',
    date: '2026-10-15',
    startMinutes: 540,
    endMinutes: 600,
    calendarId: ACCOUNT_ID,
    sourceAccountId: ACCOUNT_ID,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A prior successful sync, so a local row is not treated as "edited since". */
function seedSyncedState(): void {
  repos.calendarSyncRepository.replace([
    {
      id: ACCOUNT_ID,
      accountId: ACCOUNT_ID,
      provider: 'caldav',
      connected: true,
      lastSyncedAt: '2026-10-14T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-14T00:00:00.000Z',
    },
  ]);
}

beforeEach(() => {
  repos.calendarEventRepository.replace([]);
  repos.calendarSyncRepository.replace([]);
  repos.inboxAccountRepository.replace([account()]);
});

describe('CalendarSyncService', () => {
  it('inserts remote events and records a connected state', async () => {
    const fake = fakeProvider([remoteEvent()]);
    const service = serviceWith({
      provider: fake.provider,
      providerCalendarId: 'https://cal.example.com/work/',
      providerCalendarName: 'Work',
    });

    const state = await service.syncAccount(ACCOUNT_ID);

    expect(state).toMatchObject({ connected: true, providerCalendarName: 'Work' });
    expect(state.lastSyncedAt).toBeTruthy();
    expect(eventsFor(ACCOUNT_ID)).toHaveLength(1);
    expect(eventsFor(ACCOUNT_ID)[0]).toMatchObject({
      name: 'Standup',
      calendarId: ACCOUNT_ID,
      sourceAccountId: ACCOUNT_ID,
      providerEventId: 'uid1',
      providerEtag: '"etag-1"',
    });
  });

  it('pushes a local-only event and stores the identity it comes back with', async () => {
    const fake = fakeProvider([]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    repos.calendarEventRepository.add(localEvent({ id: 'local-1' }));

    await service.syncAccount(ACCOUNT_ID);

    expect(fake.calls).toContain('create:Focus block');
    expect(eventsFor(ACCOUNT_ID)[0]).toMatchObject({ providerEtag: '"new"' });
    expect(eventsFor(ACCOUNT_ID)[0]!.providerEventId).toBeTruthy();
  });

  it('records a push refusal on the event instead of dropping it', async () => {
    const fake = fakeProvider([]);
    fake.provider.createEvent = async () => {
      throw new Error('The calendar server denied the PUT request.');
    };
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    repos.calendarEventRepository.add(localEvent({ id: 'local-1' }));

    await service.syncAccount(ACCOUNT_ID);

    expect(repos.calendarEventRepository.list()[0]!.syncError).toContain('denied the PUT');
  });

  it('pulls a remote change onto the local event', async () => {
    const fake = fakeProvider([remoteEvent({ name: 'Renamed on the phone' })]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    // Synced before, and not edited since — so the remote copy is authoritative.
    seedSyncedState();
    repos.calendarEventRepository.add(
      localEvent({
        id: 'local-1',
        name: 'Standup',
        endMinutes: 570,
        providerEventId: 'uid1',
        providerEtag: '"etag-1"',
      }),
    );

    await service.syncAccount(ACCOUNT_ID);

    expect(repos.calendarEventRepository.list()[0]!.name).toBe('Renamed on the phone');
  });

  it('removes a local event deleted on the provider', async () => {
    const fake = fakeProvider([]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    seedSyncedState();
    repos.calendarEventRepository.add(localEvent({ id: 'local-1', providerEventId: 'uid1' }));

    await service.syncAccount(ACCOUNT_ID);

    expect(repos.calendarEventRepository.list()).toHaveLength(0);
  });

  it('reports a missing calendar consent instead of failing silently', async () => {
    const service = serviceWith({
      needsAuth: true,
      error: 'Connect this account’s calendar with Microsoft to sync it.',
    });

    const state = await service.syncAccount(ACCOUNT_ID);

    expect(state).toMatchObject({ connected: false, needsCalendarAuth: true });
    expect(state.lastError).toContain('Connect this account’s calendar');
  });

  it('records a provider failure without claiming the calendar is connected', async () => {
    const service = serviceWith({
      provider: {
        calendarName: 'Work',
        listEvents: async () => {
          throw new Error('The calendar server timed out.');
        },
        createEvent: async () => ({ id: 'x' }),
        updateEvent: async () => ({ id: 'x' }),
        deleteEvent: async () => {},
      },
    });

    const state = await service.syncAccount(ACCOUNT_ID);

    expect(state.connected).toBe(false);
    expect(state.lastError).toContain('timed out');
  });

  it('syncs every account', async () => {
    const fake = fakeProvider([remoteEvent()]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });

    const states = await service.syncAll();

    expect(states).toHaveLength(1);
    expect(states[0]!.accountId).toBe(ACCOUNT_ID);
  });

  it('refuses to sync an account that does not exist', async () => {
    await expect(serviceWith({}).syncAccount('missing')).rejects.toThrow(/not found/);
  });

  it('pushes a single event on demand and returns the stored row', async () => {
    const fake = fakeProvider([]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    const event = localEvent({ id: 'local-1' });
    repos.calendarEventRepository.add(event);

    const pushed = await service.pushEvent(event);

    expect(fake.calls).toContain('create:Focus block');
    expect(pushed.providerEventId).toBeTruthy();
  });

  it('deletes remotely on demand, and leaves the local row alone', async () => {
    const fake = fakeProvider([]);
    const service = serviceWith({ provider: fake.provider, providerCalendarId: 'cal-1' });
    const event = localEvent({ id: 'local-1', providerEventId: 'uid1' });
    repos.calendarEventRepository.add(event);

    await service.removeEvent(event);

    expect(fake.calls).toContain('delete:uid1');
    expect(repos.calendarEventRepository.list()).toHaveLength(1);
  });
});
