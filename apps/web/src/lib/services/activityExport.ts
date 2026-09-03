import type { ActivityEvent } from '@lofiaistudio/shared';
import { api } from '@/lib/api';

/**
 * Activity filtering/export. Extracted from the orchestration store so the
 * store holds state only, and file/blob handling lives in a service.
 */

export type ActivityExportFormat = 'csv' | 'json';

function buildQuery(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) query.set(key, value);
  });
  return query.toString();
}

function toCsv(activity: ActivityEvent[]): string {
  return [
    'id,type,title,message,tone,projectId,userId,workspaceId,createdAt,costAmount,costCurrency,flagKey,flagVariation',
    ...activity.map((e) =>
      [
        e.id,
        e.type,
        (e.title ?? '').replace(/\n/g, ' '),
        (e.message ?? '').replace(/\n/g, ' '),
        e.tone,
        e.projectId ?? '',
        e.userId ?? '',
        e.workspaceId ?? '',
        e.createdAt ?? '',
        e.cost?.amount ?? '',
        e.cost?.currency ?? 'USD',
        e.flagKey ?? '',
        e.flagVariation ?? '',
      ].join(',')
    ),
  ].join('\n');
}

function downloadBlob(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportFilteredActivity(
  params: Record<string, string | undefined>,
  format: ActivityExportFormat
): Promise<void> {
  const activity = await api<ActivityEvent[]>(`/api/activity?${buildQuery(params)}`);
  const content =
    format === 'json' ? JSON.stringify(activity, null, 2) : toCsv(activity);
  downloadBlob(
    content,
    format === 'json' ? 'application/json' : 'text/csv',
    `activity-export-${new Date().toISOString()}.${format}`
  );
}
