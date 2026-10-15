import type { CalendarSource, CalendarSyncState, EmailAccountConfig } from '@lofiaistudio/shared';
import { EMAIL_AUTH_GUIDANCE, calendarSyncMechanism, isEmailProvider } from '@lofiaistudio/shared';

/**
 * The calendars the panel shows, derived — never stored.
 *
 * Two are built in: **Local** (where the panel writes events) and **Agents &
 * workflows** (a read-only overlay of scheduled runs). One more is produced per
 * connected Inbox email account, but those are marked `connected: false`: this
 * build has no CalDAV/Graph calendar sync, so claiming "live" would be a lie. The
 * subtitle says so and the rail leaves them unticked.
 *
 * Keeping this in one module means the colour a calendar is drawn with is decided
 * once, not re-derived in the grid, the month chips and the checkbox separately.
 */

export const LOCAL_CALENDAR_ID = 'local';
export const AGENTS_CALENDAR_ID = 'agents';

/** The built-in calendars' colours (the mock's green and amber). */
export const CALENDAR_COLORS: Record<string, string> = {
  [LOCAL_CALENDAR_ID]: '#0fa97f',
  [AGENTS_CALENDAR_ID]: '#e08a1e',
};

/** Account calendars cycle through the shared accent palette, deterministically. */
const ACCOUNT_COLORS = ['#6d4aff', '#e0449c', '#14a3c7', '#e5484d', '#d9822b'];

/** The colour for the nth account calendar. */
export function accountColor(index: number): string {
  return ACCOUNT_COLORS[index % ACCOUNT_COLORS.length] ?? '#6d4aff';
}

/** The provider's human name, from the same registry the account modal uses. */
function providerLabel(provider: string): string {
  return isEmailProvider(provider) ? EMAIL_AUTH_GUIDANCE[provider].label : provider;
}

/**
 * Every calendar the rail lists: the two built-ins then one per email account.
 *
 * An account's calendar is `connected` only once the server has actually reached
 * it (`CalendarSyncState.connected`) — so the rail never claims a sync that has
 * not happened, and shows the server's own reason when it has not.
 */
export function calendarSources(accounts: EmailAccountConfig[], states: CalendarSyncState[] = []): CalendarSource[] {
  const builtIn: CalendarSource[] = [
    {
      id: LOCAL_CALENDAR_ID,
      name: 'Local',
      subtitle: 'Stays on this machine',
      color: CALENDAR_COLORS[LOCAL_CALENDAR_ID]!,
      kind: 'local',
      connected: true,
    },
    {
      id: AGENTS_CALENDAR_ID,
      name: 'Agents & workflows',
      subtitle: 'Scheduled runs',
      color: CALENDAR_COLORS[AGENTS_CALENDAR_ID]!,
      kind: 'agents',
      connected: true,
    },
  ];

  const fromAccounts: CalendarSource[] = accounts.map((account, index) => {
    const state = states.find((candidate) => candidate.accountId === account.id);
    const connected = Boolean(state?.connected);
    return {
      id: account.id,
      name: account.email || account.label,
      subtitle: connected
        ? `${state?.providerCalendarName ?? providerLabel(account.provider)} · synced`
        : (state?.lastError ?? notConnectedReason(account.provider)),
      color: accountColor(index),
      kind: 'account',
      connected,
    };
  });

  return [...builtIn, ...fromAccounts];
}

/** What the rail says about a calendar that is not syncing yet. */
function notConnectedReason(provider: string): string {
  return calendarSyncMechanism(provider) === 'graph'
    ? 'Connect this calendar to sync it'
    : 'Calendar sync not connected';
}

/** The source with this id, or `undefined` when the calendar is not listed. */
export function sourceById(sources: CalendarSource[], id: string): CalendarSource | undefined {
  return sources.find((source) => source.id === id);
}

/** The colour to draw an event with; the accent when the source is unknown. */
export function calendarColor(sources: CalendarSource[], id: string): string {
  return sourceById(sources, id)?.color ?? '#6d4aff';
}
