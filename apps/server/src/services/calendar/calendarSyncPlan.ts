import type { CalendarEvent } from '@lofiaistudio/shared';

/**
 * The reconciliation rule for one account's calendar, as a pure function.
 *
 * Direction is decided per event with the data that already exists:
 *
 * - a local event **edited since the last sync** (`updatedAt > lastSyncedAt`)
 *   is pushed, so a change made in the studio is not lost to the remote copy;
 * - otherwise the **remote wins**, which is what makes a change made on the phone
 *   appear here;
 * - a remote etag that differs from the one last stored means the remote changed
 *   even though the local copy did not, so it is pulled;
 * - a local event whose remote counterpart has disappeared was deleted elsewhere
 *   and is removed locally — unless it was edited locally since the last sync, in
 *   which case it is recreated remotely rather than silently dropped.
 *
 * Keeping this pure is what makes the rule testable without a server.
 */

/** Where an event lives on the provider, for write-back. */
export interface ProviderEventRef {
  /** `UID` on CalDAV, `id` on Graph. */
  id: string;
  /** CalDAV resource URL. */
  href?: string;
  etag?: string;
}

/** An event as the provider reports it. */
export interface ProviderEvent {
  uid: string;
  name: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  notes?: string;
  ref: ProviderEventRef;
}

export interface SyncPlan {
  /** Remote events to insert locally. */
  insert: ProviderEvent[];
  /** Local events to overwrite from the remote copy. */
  pull: Array<{ local: CalendarEvent; remote: ProviderEvent }>;
  /** Local events to write to the provider. */
  push: Array<{ local: CalendarEvent; ref?: ProviderEventRef }>;
  /** Local events whose remote counterpart is gone. */
  remove: CalendarEvent[];
}

/** True when the two events already agree, so nothing has to be written. */
export function sameContent(local: CalendarEvent, remote: ProviderEvent): boolean {
  return (
    local.name === remote.name &&
    local.date === remote.date &&
    local.startMinutes === remote.startMinutes &&
    local.endMinutes === remote.endMinutes &&
    (local.notes ?? '') === (remote.notes ?? '')
  );
}

/**
 * Decide what has to change for one account.
 *
 * `local` should already be filtered to this account's events.
 */
export function planSync(local: CalendarEvent[], remote: ProviderEvent[], lastSyncedAt?: string): SyncPlan {
  const plan: SyncPlan = { insert: [], pull: [], push: [], remove: [] };
  const syncedAt = lastSyncedAt ? Date.parse(lastSyncedAt) : 0;
  const editedLocally = (event: CalendarEvent) => Date.parse(event.updatedAt) > syncedAt;

  const remoteById = new Map(remote.map((event) => [event.ref.id, event]));

  for (const event of local) {
    const ref = event.providerEventId
      ? {
          id: event.providerEventId,
          ...(event.providerHref ? { href: event.providerHref } : {}),
          ...(event.providerEtag ? { etag: event.providerEtag } : {}),
        }
      : undefined;
    const counterpart = ref ? remoteById.get(ref.id) : undefined;

    if (!ref) {
      // Local-only: it has never been on the provider.
      plan.push.push({ local: event });
      continue;
    }
    if (!counterpart) {
      // Gone remotely. A local edit since the last sync means "recreate", not
      // "delete" — the user's change is the newer intent.
      if (editedLocally(event)) plan.push.push({ local: event, ref });
      else plan.remove.push(event);
      continue;
    }
    remoteById.delete(ref.id);

    if (editedLocally(event)) {
      if (!sameContent(event, counterpart)) plan.push.push({ local: event, ref });
      continue;
    }
    // The remote copy is authoritative; pull when it actually differs.
    if (!sameContent(event, counterpart) || counterpart.ref.etag !== event.providerEtag) {
      plan.pull.push({ local: event, remote: counterpart });
    }
  }

  // Anything left remotely has no local counterpart.
  plan.insert.push(...remoteById.values());
  return plan;
}
