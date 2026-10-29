import type { CalendarSyncState, EmailAccountConfig } from '@lofiaistudio/shared';
import { caldavBaseUrlFor, calendarSyncMechanism } from '@lofiaistudio/shared';
import { CalDavClient } from './caldavClient.js';
import { GraphCalendarClient, graphEventPayload, mapGraphEvent } from './graphCalendar.js';
import { GoogleCalendarClient, googleEventPayload, mapGoogleEvent } from './googleCalendar.js';
import type { ProviderEvent, ProviderEventRef } from './calendarSyncPlan.js';
import { parseCalendarEvents, serializeCalendarEvent, type CalendarEventInput } from './ical.js';

/**
 * The seam between "an account's calendar" and the protocol that reaches it.
 *
 * Three implementations share one interface, so the sync service and the write-back path never
 * branch on the provider: CalDAV for the providers that accept an app password, Microsoft Graph
 * for Outlook/M365, and the Google Calendar API for Gmail (Google's CalDAV refuses a password).
 */

export interface CalendarProvider {
  /** The calendar's display name, for the rail. */
  readonly calendarName: string;
  listEvents(startUtc: string, endUtc: string): Promise<ProviderEvent[]>;
  createEvent(uid: string, event: CalendarEventInput): Promise<ProviderEventRef>;
  updateEvent(ref: ProviderEventRef, event: CalendarEventInput): Promise<ProviderEventRef>;
  deleteEvent(ref: ProviderEventRef): Promise<void>;
}

export interface ProviderResolution {
  provider?: CalendarProvider;
  providerCalendarId?: string;
  providerCalendarName?: string;
  /** Why there is no provider, when there is not one. */
  error?: string;
  /** True when the account needs a calendar sign-in (or a CalDAV URL) first. */
  needsAuth?: boolean;
}

/** A CalDAV calendar bound to one collection URL. */
function caldavProvider(client: CalDavClient, calendarUrl: string, calendarName: string): CalendarProvider {
  const resourceUrl = (id: string) => `${calendarUrl.replace(/\/$/, '')}/${encodeURIComponent(id)}.ics`;
  return {
    calendarName,
    async listEvents(startUtc, endUtc) {
      const resources = await client.listEvents(calendarUrl, startUtc, endUtc);
      const events: ProviderEvent[] = [];
      for (const resource of resources) {
        for (const parsed of parseCalendarEvents(resource.ics)) {
          events.push({
            uid: parsed.uid,
            name: parsed.summary,
            date: parsed.date,
            startMinutes: parsed.startMinutes,
            endMinutes: parsed.endMinutes,
            ...(parsed.description ? { notes: parsed.description } : {}),
            ref: { id: parsed.uid, href: resource.href, ...(resource.etag ? { etag: resource.etag } : {}) },
          });
        }
      }
      return events;
    },
    async createEvent(uid, event) {
      const written = await client.putEvent(calendarUrl, uid, serializeCalendarEvent(event, { uid }));
      return { id: uid, href: written.href, ...(written.etag ? { etag: written.etag } : {}) };
    },
    async updateEvent(ref, event) {
      // `ref.href` is the resource the event was read from; fall back to the
      // deterministic path when the provider did not report one.
      const written = await client.putEvent(
        ref.href ?? resourceUrl(ref.id),
        ref.id,
        serializeCalendarEvent(event, { uid: ref.id }),
        ref.etag,
      );
      return { id: ref.id, href: written.href, ...(written.etag ? { etag: written.etag } : {}) };
    },
    async deleteEvent(ref) {
      await client.deleteEvent(ref.href ?? resourceUrl(ref.id), ref.etag);
    },
  };
}

/** The mailbox's default Graph calendar. */
function graphProvider(accessToken: string): CalendarProvider {
  const client = new GraphCalendarClient(accessToken);
  return {
    calendarName: 'Outlook calendar',
    async listEvents(startUtc, endUtc) {
      const events = await client.listEvents(startUtc, endUtc);
      const mapped: ProviderEvent[] = [];
      for (const event of events) {
        const parsed = mapGraphEvent(event);
        if (!parsed) continue;
        mapped.push({
          uid: parsed.uid,
          name: parsed.summary,
          date: parsed.date,
          startMinutes: parsed.startMinutes,
          endMinutes: parsed.endMinutes,
          ...(parsed.description ? { notes: parsed.description } : {}),
          // Graph addresses events by `id`; the iCalUId rides along as the href
          // slot so a re-created event can be matched to its old UID.
          ref: { id: event.id, ...(event.iCalUId ? { href: event.iCalUId } : {}) },
        });
      }
      return mapped;
    },
    async createEvent(_uid, event) {
      const created = await client.createEvent(graphEventPayload(event));
      return { id: created.id, ...(created.iCalUId ? { href: created.iCalUId } : {}) };
    },
    async updateEvent(ref, event) {
      await client.updateEvent(ref.id, graphEventPayload(event));
      return { id: ref.id, ...(ref.href ? { href: ref.href } : {}) };
    },
    async deleteEvent(ref) {
      await client.deleteEvent(ref.id);
    },
  };
}

/** The account's primary Google calendar. */
function googleProvider(accessToken: string): CalendarProvider {
  const client = new GoogleCalendarClient(accessToken);
  return {
    calendarName: 'Google calendar',
    async listEvents(startUtc, endUtc) {
      const events = await client.listEvents(startUtc, endUtc);
      const mapped: ProviderEvent[] = [];
      for (const event of events) {
        const parsed = mapGoogleEvent(event);
        if (!parsed) continue;
        mapped.push({
          uid: parsed.uid,
          name: parsed.summary,
          date: parsed.date,
          startMinutes: parsed.startMinutes,
          endMinutes: parsed.endMinutes,
          ...(parsed.description ? { notes: parsed.description } : {}),
          // Google addresses events by `id`; the iCalUID rides in the href slot so a re-created
          // event can still be matched to its old UID.
          ref: { id: event.id, ...(event.iCalUID ? { href: event.iCalUID } : {}) },
        });
      }
      return mapped;
    },
    async createEvent(_uid, event) {
      const created = await client.createEvent(googleEventPayload(event));
      return { id: created.id, ...(created.iCalUID ? { href: created.iCalUID } : {}) };
    },
    async updateEvent(ref, event) {
      // A PATCH changes only what is sent, which is what a local edit is.
      await client.updateEvent(ref.id, googleEventPayload(event));
      return { id: ref.id, ...(ref.href ? { href: ref.href } : {}) };
    },
    async deleteEvent(ref) {
      await client.deleteEvent(ref.id);
    },
  };
}

/**
 * Work out how to reach one account's calendar.
 *
 * Discovery (three round trips) only runs when the calendar URL is not already
 * known, so a write-back after the first sync is a single request.
 */
export async function resolveProvider(
  account: EmailAccountConfig,
  existing?: CalendarSyncState,
): Promise<ProviderResolution> {
  const mechanism = calendarSyncMechanism(account.provider);
  if (!mechanism) return { error: `${account.provider} has no calendar sync path.`, needsAuth: true };

  if (mechanism === 'google') {
    const token = account.calendarOAuthAccessToken;
    if (!token) {
      return {
        needsAuth: true,
        error: 'Connect this account’s calendar with Google to sync it.',
      };
    }
    return {
      provider: googleProvider(token),
      providerCalendarId: existing?.providerCalendarId ?? 'primary',
      providerCalendarName: existing?.providerCalendarName ?? 'Google calendar',
    };
  }

  if (mechanism === 'graph') {
    const token = account.calendarOAuthAccessToken;
    if (!token) {
      return {
        needsAuth: true,
        error: 'Connect this account’s calendar with Microsoft to sync it.',
      };
    }
    return {
      provider: graphProvider(token),
      providerCalendarId: existing?.providerCalendarId ?? 'default',
      providerCalendarName: existing?.providerCalendarName ?? 'Outlook calendar',
    };
  }

  const baseUrl = caldavBaseUrlFor(account.provider) ?? account.calendarUrl;
  if (!baseUrl) {
    // Only a CalDAV-mechanism provider reaches this branch, and Gmail no longer is one — its
    // calendar is the `google` mechanism above. So this is one message, not two.
    return { needsAuth: true, error: 'Add this account’s CalDAV URL to sync its calendar.' };
  }
  const password = account.imapPassword ?? account.smtpPassword;
  if (!password) {
    return { needsAuth: true, error: 'Calendar sync needs the account’s app password.' };
  }

  const client = new CalDavClient({
    baseUrl,
    username: account.imapUsername || account.email,
    password,
    ...(account.allowInvalidCert !== undefined ? { allowInvalidCert: account.allowInvalidCert } : {}),
  });

  // A known collection skips discovery entirely.
  if (existing?.providerCalendarId) {
    return {
      provider: caldavProvider(client, existing.providerCalendarId, existing.providerCalendarName ?? 'Calendar'),
      providerCalendarId: existing.providerCalendarId,
      ...(existing.providerCalendarName ? { providerCalendarName: existing.providerCalendarName } : {}),
    };
  }

  const calendars = await client.discoverCalendars();
  const chosen = calendars[0]!;
  return {
    provider: caldavProvider(client, chosen.url, chosen.name),
    providerCalendarId: chosen.url,
    providerCalendarName: chosen.name,
  };
}
