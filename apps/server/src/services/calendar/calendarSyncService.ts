import { randomUUID } from 'node:crypto';
import { CALENDAR_SYNC_FUTURE_DAYS, CALENDAR_SYNC_PAST_DAYS, defined } from '@lofiaistudio/shared';
import type { CalendarEvent, CalendarSyncState, EmailAccountConfig } from '@lofiaistudio/shared';
import { planSync, type ProviderEventRef } from './calendarSyncPlan.js';
import { resolveProvider, type ProviderResolution } from './calendarProviders.js';
import { calendarEventRepository, calendarSyncRepository, inboxAccountRepository } from '../repositories/index.js';
import { emailOAuthService } from '../email/emailOAuth.js';
import { createLogger } from '../logger.js';

const log = createLogger('calendar-sync');

/**
 * Two-way calendar sync for the connected email accounts.
 *
 * The reconciliation rule lives in `calendarSyncPlan.ts` (pure and unit-tested);
 * this service is the I/O around it — resolve the provider, read the window,
 * apply the plan, and push local changes back.
 *
 * Failures are recorded on the state row (`lastError`) and on the event
 * (`syncError`) rather than thrown away: a calendar that silently reverts a change
 * is worse than one that says it refused.
 */

/** The UTC window a pass asks the provider for. */
export function syncWindow(now = new Date()): { startUtc: string; endUtc: string } {
  const start = new Date(now);
  start.setDate(start.getDate() - CALENDAR_SYNC_PAST_DAYS);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setDate(end.getDate() + CALENDAR_SYNC_FUTURE_DAYS);
  end.setHours(23, 59, 59, 999);
  return { startUtc: start.toISOString(), endUtc: end.toISOString() };
}

/** The provider-facing shape of a stored event. */
function eventInput(event: CalendarEvent) {
  return {
    name: event.name,
    date: event.date,
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
    ...(event.notes ? { notes: event.notes } : {}),
  };
}

/** The identity a stored event already has on its provider. */
function eventRef(event: CalendarEvent): ProviderEventRef | undefined {
  if (!event.providerEventId) return undefined;
  return {
    id: event.providerEventId,
    ...(event.providerHref ? { href: event.providerHref } : {}),
    ...(event.providerEtag ? { etag: event.providerEtag } : {}),
  };
}

/**
 * A patch that clears optional keys.
 *
 * `exactOptionalPropertyTypes` forbids `{ key: undefined }` in a `Partial<T>`, but
 * the repository merges a patch with a spread and stores JSON — so an explicit
 * `undefined` is exactly how a key is removed. This helper is the one place that
 * cast lives, so the intent is stated once instead of at each call site.
 */
function patchWithClearedKeys<T>(patch: Record<string, unknown>): Partial<T> {
  return patch as unknown as Partial<T>;
}

export class CalendarSyncService {
  /**
   * `resolve` is injected so the service can be tested against a fake calendar;
   * production uses the real provider seam.
   */
  constructor(
    private readonly resolve: (
      account: EmailAccountConfig,
      existing?: CalendarSyncState,
    ) => Promise<ProviderResolution> = resolveProvider,
  ) {}

  /** Every account's sync state. */
  listStates(): CalendarSyncState[] {
    return calendarSyncRepository.list();
  }

  /** One account's sync state, or undefined when it has never synced. */
  getState(accountId: string): CalendarSyncState | undefined {
    return calendarSyncRepository.list().find((state) => state.accountId === accountId);
  }

  /** The events stored for one account's calendar. */
  private localEvents(accountId: string): CalendarEvent[] {
    return calendarEventRepository.list().filter((event) => event.sourceAccountId === accountId);
  }

  /** Write (or replace) the state row for an account. */
  private saveState(
    accountId: string,
    provider: CalendarSyncState['provider'],
    patch: Partial<CalendarSyncState>,
  ): CalendarSyncState {
    const now = new Date().toISOString();
    const existing = this.getState(accountId);
    const next: CalendarSyncState = {
      ...(existing ?? { id: accountId, accountId, provider, connected: false, createdAt: now }),
      provider,
      ...patch,
      updatedAt: now,
    };
    calendarSyncRepository.add(next);
    return next;
  }

  /**
   * One account's full pass: read the window, reconcile, write back, and record
   * the outcome.
   */
  async syncAccount(accountId: string): Promise<CalendarSyncState> {
    const account = inboxAccountRepository.list().find((entry) => entry.id === accountId);
    if (!account) throw new Error(`Email account not found: ${accountId}`);

    const existing = this.getState(accountId);
    const providerKind = account.provider === 'outlook' ? 'graph' : 'caldav';

    try {
      // A Graph token is short-lived; refresh it before asking for anything.
      const fresh = await emailOAuthService.ensureFreshCalendarToken(account);
      if (fresh.refreshed) inboxAccountRepository.update(account.id, fresh.account);

      const resolution = await this.resolve(fresh.account, existing);
      if (!resolution.provider) {
        return this.saveState(accountId, providerKind, {
          connected: false,
          ...defined('needsCalendarAuth', resolution.needsAuth),
          ...defined('lastError', resolution.error),
        });
      }

      const { startUtc, endUtc } = syncWindow();
      const remote = await resolution.provider.listEvents(startUtc, endUtc);
      const plan = planSync(this.localEvents(accountId), remote, existing?.lastSyncedAt);
      const now = new Date().toISOString();
      const calendarId = resolution.providerCalendarId ?? accountId;

      for (const event of plan.insert) {
        calendarEventRepository.add({
          id: randomUUID(),
          name: event.name,
          date: event.date,
          startMinutes: event.startMinutes,
          endMinutes: event.endMinutes,
          calendarId: accountId,
          sourceAccountId: accountId,
          providerCalendarId: calendarId,
          providerEventId: event.ref.id,
          ...defined('providerHref', event.ref.href),
          ...defined('providerEtag', event.ref.etag),
          ...defined('notes', event.notes),
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const { local, remote: incoming } of plan.pull) {
        calendarEventRepository.update(
          local.id,
          patchWithClearedKeys<CalendarEvent>({
            name: incoming.name,
            date: incoming.date,
            startMinutes: incoming.startMinutes,
            endMinutes: incoming.endMinutes,
            ...defined('notes', incoming.notes),
            providerCalendarId: calendarId,
            providerEventId: incoming.ref.id,
            ...defined('providerHref', incoming.ref.href),
            ...defined('providerEtag', incoming.ref.etag),
            // A pulled event is in sync again, so any earlier refusal is cleared.
            syncError: undefined,
            updatedAt: now,
          }),
        );
      }

      for (const event of plan.remove) calendarEventRepository.remove(event.id);
      for (const { local, ref } of plan.push) await this.writeBack(local, resolution.provider, ref);

      log.info(
        `synced ${accountId}: ${plan.insert.length} in, ${plan.pull.length} updated, ${plan.push.length} out, ${plan.remove.length} removed`,
      );
      return this.saveState(
        accountId,
        providerKind,
        patchWithClearedKeys<CalendarSyncState>({
          connected: true,
          lastSyncedAt: now,
          providerCalendarId: calendarId,
          ...defined('providerCalendarName', resolution.providerCalendarName),
          needsCalendarAuth: false,
          lastError: undefined,
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(`sync failed for ${accountId}: ${message}`);
      return this.saveState(accountId, providerKind, { ...defined('lastError', message) });
    }
  }

  /** Every account that has a calendar, one after another. */
  async syncAll(): Promise<CalendarSyncState[]> {
    const states: CalendarSyncState[] = [];
    for (const account of inboxAccountRepository.list()) {
      try {
        states.push(await this.syncAccount(account.id));
      } catch (error) {
        log.warn(`skipped ${account.id}: ${(error as Error).message}`);
      }
    }
    return states;
  }

  /** Push one stored event to its provider and return the updated row. */
  async pushEvent(event: CalendarEvent): Promise<CalendarEvent> {
    const accountId = event.sourceAccountId;
    if (!accountId) return event;
    const account = inboxAccountRepository.list().find((entry) => entry.id === accountId);
    if (!account) return event;
    const resolution = await this.resolve(account, this.getState(accountId));
    if (!resolution.provider) return event;
    await this.writeBack(event, resolution.provider);
    return calendarEventRepository.list().find((entry) => entry.id === event.id) ?? event;
  }

  /**
   * Remove an event from its provider.
   *
   * Local deletion happens either way: a provider that cannot be reached must not
   * leave the user unable to delete an event. The failure is logged, and the next
   * sync pass will not resurrect it because the local row is gone.
   */
  async removeEvent(event: CalendarEvent): Promise<void> {
    const accountId = event.sourceAccountId;
    const ref = eventRef(event);
    if (!accountId || !ref) return;
    const account = inboxAccountRepository.list().find((entry) => entry.id === accountId);
    if (!account) return;
    const resolution = await this.resolve(account, this.getState(accountId));
    if (!resolution.provider) return;
    try {
      await resolution.provider.deleteEvent(ref);
    } catch (error) {
      log.warn(`could not delete ${ref.id} remotely: ${(error as Error).message}`);
    }
  }

  /**
   * Push one local event to its provider and store the identity it comes back
   * with. A refusal is written to `syncError` on the event, so the panel can show
   * it instead of the next sync silently reverting the change.
   */
  private async writeBack(
    event: CalendarEvent,
    provider: NonNullable<ProviderResolution['provider']>,
    ref?: ProviderEventRef,
  ): Promise<void> {
    const existing = ref ?? eventRef(event);
    try {
      const written = existing
        ? await provider.updateEvent(existing, eventInput(event))
        : await provider.createEvent(randomUUID(), eventInput(event));
      calendarEventRepository.update(
        event.id,
        patchWithClearedKeys<CalendarEvent>({
          providerEventId: written.id,
          ...defined('providerHref', written.href),
          ...defined('providerEtag', written.etag),
          syncError: undefined,
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      calendarEventRepository.update(event.id, {
        syncError: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export const calendarSyncService = new CalendarSyncService();
