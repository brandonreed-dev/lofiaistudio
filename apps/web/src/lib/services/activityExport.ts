import type { ActivityEvent } from '@lofiaistudio/shared';
import { downloadBlob } from './downloadFile';

/**
 * Activity export.
 *
 * The panel exports the rows it is showing — the same filtered, sorted set the
 * log renders — rather than issuing a second request with a different filter
 * set. That was the old bug: the file could contain events the screen hid.
 */

export type ActivityExportFormat = 'csv' | 'json';

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV of the given rows, with every field the panel can show. */
export function serializeActivityCsv(events: ActivityEvent[]): string {
  const header = [
    'id',
    'time',
    'type',
    'title',
    'message',
    'status',
    'tone',
    'entity_type',
    'entity_id',
    'project_id',
    'environment',
    'model_id',
    'runtime',
    'duration_ms',
    'tokens_in',
    'tokens_out',
    'tokens_total',
    'trigger',
    'error',
    'cost_amount',
    'cost_currency',
  ];
  const rows = events.map((event) =>
    [
      event.id,
      event.createdAt,
      event.type,
      event.title,
      event.message,
      event.status ?? '',
      event.tone,
      event.entityType ?? '',
      event.entityId ?? '',
      event.projectId ?? '',
      event.environment ?? '',
      event.modelId ?? '',
      event.runtime ?? '',
      event.durationMs ?? '',
      event.tokens?.prompt ?? '',
      event.tokens?.completion ?? '',
      event.tokens?.total ?? '',
      event.trigger ?? '',
      event.error ?? '',
      event.cost?.amount ?? '',
      event.cost?.currency ?? '',
    ]
      .map(csvCell)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function serializeActivityJson(events: ActivityEvent[]): string {
  return JSON.stringify(events, null, 2);
}

/** Serialise and download the rows on screen. */
export function downloadActivity(events: ActivityEvent[], format: ActivityExportFormat): void {
  const content = format === 'json' ? serializeActivityJson(events) : serializeActivityCsv(events);
  downloadBlob(
    content,
    format === 'json' ? 'application/json' : 'text/csv',
    // Colons are illegal in Windows filenames, and an ISO timestamp has two.
    `activity-export-${new Date().toISOString().replace(/[:.]/g, '-')}.${format}`,
  );
}
