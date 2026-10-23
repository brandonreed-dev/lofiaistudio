import { IntegrationCard } from './IntegrationCard';
import type { IntegrationActionId, IntegrationActionResult, IntegrationRow } from '../types';

/** The card grid. The mock's `auto-fill, minmax(320px, 1fr)`, in the app's tokens. */
export function IntegrationGrid({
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
    <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
      {rows.map((row) => (
        <IntegrationCard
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
