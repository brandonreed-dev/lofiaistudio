// ============================================
// Calendar Types
// ============================================

/**
 * A stored calendar event.
 *
 * **Time model.** The day is a local calendar date (`YYYY-MM-DD`) and the times
 * are minutes from local midnight. A locally hosted, single-user studio does not
 * need timezone math to draw a week grid, and this representation makes the
 * panel's lane layout, conflict detection and free-slot search plain integer
 * arithmetic (and trivially unit-testable). Timezones, all-day events and
 * recurrence are explicitly out of scope for this version.
 *
 * The title is stored as `name` rather than `title` so the event rides the same
 * generic CRUD surface as every other collection (`createCrudRoutes` requires a
 * `name` for the collections the UI always names, and its activity message reads
 * `<name> was created`). The panel labels the field "Title".
 */
export interface CalendarEvent {
  id: string;
  /** Event title (labelled "Title" in the UI). */
  name: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  /** Start, minutes from local midnight (0–1439). */
  startMinutes: number;
  /** End, minutes from local midnight; always greater than `startMinutes`. */
  endMinutes: number;
  /**
   * Which calendar the event belongs to: `local`, `agents`, or a connected
   * Inbox email-account id (see `CalendarSourceId`).
   */
  calendarId: string;
  /** Free-form notes shown in the detail panel. */
  notes?: string;
  /** The project the event belongs to, stamped on create. */
  projectId?: string;
  /** The inbox message this event was created from, when there is one. */
  linkedMessageId?: string;
  linkedMessageSubject?: string;
  /**
   * Where the event lives on the provider, when it was synced from (or pushed
   * to) a remote calendar. Absent means the event is local-only.
   */
  sourceAccountId?: string;
  /** The provider's calendar id/URL the event belongs to. */
  providerCalendarId?: string;
  /** The provider's own event id (`UID` on CalDAV, `id` on Graph). */
  providerEventId?: string;
  /** The CalDAV resource URL, needed to update/delete a specific event. */
  providerHref?: string;
  /** The provider's entity tag, sent back with writes so a conflict is refused. */
  providerEtag?: string;
  /**
   * The last write-back failure, kept so the panel can say the remote calendar
   * refused a change instead of the next sync silently reverting it.
   */
  syncError?: string;
  createdAt: string;
  updatedAt: string;
}

/** How an account's calendar is reached. `null` = no calendar path. */
export type CalendarSyncProvider = 'caldav' | 'graph';

/**
 * Per-account calendar-sync state (stored under the `calendarSync` collection,
 * one row per account).
 *
 * Discovery is expensive and the answer does not change, so the calendar URL is
 * kept here once found; `connected` is what the panel's rail reads, and
 * `lastError` is why it is not.
 */
export interface CalendarSyncState {
  /** The account id — the same value as `accountId`, so the row is keyed by it. */
  id: string;
  accountId: string;
  provider: CalendarSyncProvider;
  /** The provider calendar this account syncs (CalDAV collection URL, Graph id). */
  providerCalendarId?: string;
  /** Human name of that calendar, for the rail. */
  providerCalendarName?: string;
  /** True once a provider call has succeeded; drives the rail's "connected" state. */
  connected: boolean;
  lastSyncedAt?: string;
  /** Why the last sync failed, verbatim from the provider where possible. */
  lastError?: string;
  /**
   * True when the account still needs a calendar sign-in (Microsoft Graph needs
   * its own consent; CalDAV reuses the account's mail credentials).
   */
  needsCalendarAuth?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** The built-in calendars. Email-account calendars use the account's own id. */
export type CalendarSourceId = 'local' | 'agents';

/** Where a calendar comes from, which decides whether its events are editable. */
export type CalendarSourceKind = 'local' | 'agents' | 'account';

/**
 * A calendar shown in the panel rail.
 *
 * Sources are *derived*, never stored: `local` always exists, `agents` is a
 * read-only overlay computed from scheduled tasks and workflow runs, and one
 * entry is produced per connected Inbox email account. An email-account calendar
 * reports `connected: false` until calendar sync actually ships — the panel says
 * so rather than claiming "live".
 */
export interface CalendarSource {
  id: string;
  name: string;
  /** Secondary line under the name (e.g. `Stays on this machine`). */
  subtitle: string;
  /** Swatch colour used for events, chips and the checkbox. */
  color: string;
  kind: CalendarSourceKind;
  /** False for email-account calendars, whose events are not synced yet. */
  connected: boolean;
}

/** The window a sync pass asks the provider for, in days either side of today. */
export const CALENDAR_SYNC_PAST_DAYS = 30;
export const CALENDAR_SYNC_FUTURE_DAYS = 90;

/** The default time window the day/week grid renders (07:00–21:00). */
export const CALENDAR_DAY_START_MINUTES = 7 * 60;
export const CALENDAR_DAY_END_MINUTES = 21 * 60;
/** The window and step the free-slot search uses (09:00–18:00, 15-minute steps). */
export const CALENDAR_FREE_SLOT_START_MINUTES = 9 * 60;
export const CALENDAR_FREE_SLOT_END_MINUTES = 18 * 60;
export const CALENDAR_SLOT_STEP_MINUTES = 15;
