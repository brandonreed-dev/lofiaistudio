import { describe, expect, it } from 'vitest';
import type { EmailAccountConfig } from '@lofiaistudio/shared';
import {
  AGENTS_CALENDAR_ID,
  LOCAL_CALENDAR_ID,
  accountColor,
  calendarColor,
  calendarSources,
  sourceById,
} from './calendarCatalog';

function account(overrides: Partial<EmailAccountConfig> & { id: string }): EmailAccountConfig {
  return {
    provider: 'gmail',
    label: 'Gmail',
    email: 'brandonreed.dev@gmail.com',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    imapUsername: 'brandonreed.dev@gmail.com',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    smtpSecurity: 'ssl',
    smtpUsername: 'brandonreed.dev@gmail.com',
    syncEnabled: true,
    syncIntervalMinutes: 15,
    status: 'connected',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('calendarSources', () => {
  it('always lists the two built-in calendars first', () => {
    const sources = calendarSources([]);
    expect(sources.map((source) => source.id)).toEqual([LOCAL_CALENDAR_ID, AGENTS_CALENDAR_ID]);
    expect(sources[0]).toMatchObject({ kind: 'local', connected: true });
    expect(sources[1]).toMatchObject({ kind: 'agents', connected: true });
  });

  it('lists an email account as a not-yet-connected calendar', () => {
    const sources = calendarSources([account({ id: 'acc-1' })]);
    expect(sources).toHaveLength(3);
    expect(sources[2]).toMatchObject({
      id: 'acc-1',
      name: 'brandonreed.dev@gmail.com',
      kind: 'account',
      connected: false,
    });
    // Never claims a sync that has not happened.
    expect(sources[2]!.subtitle).toBe('Calendar sync not connected');
  });

  it('points a Microsoft account at the calendar consent', () => {
    const sources = calendarSources([account({ id: 'acc-2', provider: 'outlook' })]);

    expect(sources[2]!.subtitle).toBe('Connect this calendar to sync it');
  });

  it('reports a connected calendar with the provider name', () => {
    const sources = calendarSources(
      [account({ id: 'acc-1' })],
      [
        {
          id: 'acc-1',
          accountId: 'acc-1',
          provider: 'caldav',
          connected: true,
          providerCalendarName: 'Work',
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    );

    expect(sources[2]).toMatchObject({ connected: true, subtitle: 'Work · synced' });
  });

  it('surfaces the server’s own reason when a calendar is not syncing', () => {
    const sources = calendarSources(
      [account({ id: 'acc-1' })],
      [
        {
          id: 'acc-1',
          accountId: 'acc-1',
          provider: 'caldav',
          connected: false,
          lastError: 'The calendar server refused the sign-in.',
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
    );

    expect(sources[2]!.subtitle).toBe('The calendar server refused the sign-in.');
  });
});

describe('colours', () => {
  it('cycles the account palette deterministically', () => {
    expect(accountColor(0)).toBe(accountColor(5));
    expect(accountColor(1)).not.toBe(accountColor(0));
  });

  it('resolves a source colour and falls back for an unknown calendar', () => {
    const sources = calendarSources([account({ id: 'acc-1' })]);
    expect(calendarColor(sources, LOCAL_CALENDAR_ID)).toBe('#0fa97f');
    expect(calendarColor(sources, 'nope')).toBe('#6d4aff');
    expect(sourceById(sources, 'acc-1')?.id).toBe('acc-1');
  });
});
