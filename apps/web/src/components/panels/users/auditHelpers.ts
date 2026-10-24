import type { ActivityEvent } from '@lofiaistudio/shared';
import { AUDIT_FAMILIES, auditLabel } from './usersCatalog';
import type { AuditFamily, AuditFilters, AuditRow } from './types';

/**
 * The audit log's pure half: which family an event belongs to, and which rows a
 * filter leaves.
 *
 * The panel fetches the events it can show (`GET /api/activity` with the auth/user/
 * role/organization types) and filters them here, so a family click costs no
 * request and the counts beside the families cannot disagree with the rows.
 */

/** The family an event type belongs to; `all` when no family claims it. */
export function auditFamilyFor(type: string): AuditFamily {
  for (const family of AUDIT_FAMILIES) {
    if (family.value !== 'all' && family.types.includes(type)) return family.value;
  }
  return 'all';
}

/** Every recorded event the console can show, labelled and classified. */
export function auditRows(events: readonly ActivityEvent[]): AuditRow[] {
  return events.map((event) => ({
    event,
    family: auditFamilyFor(event.type),
    label: auditLabel(event.type),
  }));
}

/**
 * How many rows each family holds — counted over the rows **before** the family
 * filter is applied, so the counts describe what is available rather than what the
 * current selection happens to contain.
 */
export function auditFamilyCounts(rows: readonly AuditRow[]): Record<AuditFamily, number> {
  const counts = { all: rows.length, signin: 0, failed: 0, access: 0, invite: 0, session: 0 } as Record<
    AuditFamily,
    number
  >;
  for (const row of rows) {
    if (row.family !== 'all') counts[row.family] += 1;
  }
  return counts;
}

/**
 * Apply the family and search filters.
 *
 * Search covers the title, the message, the event type and the entity id — the
 * fields a row actually shows — and is case-insensitive.
 */
export function filterAudit(rows: readonly AuditRow[], filters: AuditFilters): AuditRow[] {
  const query = filters.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.family !== 'all' && row.family !== filters.family) return false;
    if (!query) return true;
    const { event } = row;
    return [event.title, event.message, event.type, event.entityId, event.entityType]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(query));
  });
}
