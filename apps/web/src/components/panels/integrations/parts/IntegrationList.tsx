import { IntegrationListRow } from './IntegrationListRow';
import type { IntegrationActionId, IntegrationActionResult, IntegrationRow } from '../types';

/** The list layout: one panel, one row per integration. */
export function IntegrationList({
  rows,
  results,
  busyId,
  onAction,
}: {
  rows: IntegrationRow[];
  results: Record<string, IntegrationActionResult>;
  busyId: string | null;
  onAction: (row: IntegrationRow, action: IntegrationActionId) => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border-c)] bg-[var(--bg-1)]">
      {rows.map((row) => (
        <IntegrationListRow
          key={row.id}
          row={row}
          {...(results[row.id] ? { result: results[row.id] } : {})}
          busy={busyId === row.id}
          onAction={(action) => onAction(row, action)}
        />
      ))}
    </div>
  );
}
