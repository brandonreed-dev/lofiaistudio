import { ACTIVITY_STATUS_META, typeMeta } from '../../activityCatalog';
import type { ActivityOutcome } from '../../types';

/** The event type, coloured by the catalog rather than a per-type hex table. */
export function ActivityTypeChip({ type }: { type: string }) {
  const meta = typeMeta(type);
  return (
    <span
      className="inline-block max-w-full truncate rounded-md px-2 py-0.5 align-middle text-[11px] font-bold text-white"
      style={{ backgroundColor: meta.color }}
      title={type}
    >
      {meta.label}
    </span>
  );
}

/** Success / warning / error / info, and the honest “unknown” for legacy rows. */
export function ActivityStatusPill({ outcome }: { outcome: ActivityOutcome }) {
  const meta = ACTIVITY_STATUS_META[outcome];
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-bold"
      style={{ color: meta.color }}
    >
      <i className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: meta.color }} aria-hidden="true" />
      {outcome === 'success' ? 'success' : meta.label.toLowerCase()}
    </span>
  );
}
