import { ACTIVITY_STATUS_META } from '../activityCatalog';
import { eventOutcome, formatActivityTime, formatCount, formatDuration, tokenTotal } from '../activityHelpers';
import type { ActivityEventLike } from '../types';
import { ActivityStatusPill, ActivityTypeChip } from './shared/ActivityBadges';

/**
 * One log row.
 *
 * The Event cell is the row's control — a real button — so a keyboard user can
 * open any row. The `<tr>` deliberately has no click handler and is not a tab
 * stop: `role="button"` on a table row would announce the whole grid as one
 * control and swallow the cell semantics.
 */
export function ActivityLogRow({
  event,
  dense,
  selected,
  projectName,
  onOpen,
}: {
  event: ActivityEventLike;
  dense: boolean;
  selected: boolean;
  projectName?: string;
  onOpen: (event: ActivityEventLike) => void;
}) {
  const outcome = eventOutcome(event);
  const color = ACTIVITY_STATUS_META[outcome].color;
  const meta = [event.entityType, projectName, event.environment].filter(Boolean).join(' · ');

  return (
    <tr className={selected ? 'bg-[var(--accent)]/10' : 'hover:bg-[var(--bg-2)]'}>
      <td className="w-1 p-0 pl-2" aria-hidden="true">
        <span className="block w-1 rounded-sm" style={{ backgroundColor: color, height: dense ? 28 : 40 }} />
      </td>
      <td className="px-2 py-2 align-middle">
        <ActivityTypeChip type={event.type} />
      </td>
      <td className="min-w-0 px-2 py-2 align-middle">
        <button
          type="button"
          onClick={() => onOpen(event)}
          className="w-full cursor-pointer text-left"
          aria-label={`Open ${event.title} (${event.type}, ${outcome})`}
        >
          <span className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{event.title}</span>
          {!dense && <span className="mt-0.5 block truncate text-xs text-[var(--text-2)]">{event.message}</span>}
          {!dense && meta && <span className="mt-0.5 block truncate text-[11px] text-[var(--text-3)]">{meta}</span>}
        </button>
      </td>
      <td className="hidden max-w-[170px] truncate px-2 py-2 align-middle text-xs text-[var(--text-2)] md:table-cell">
        {event.modelId ?? '—'}
        {event.runtime && <span className="block text-[11px] text-[var(--text-3)]">{event.runtime}</span>}
      </td>
      <td className="hidden px-2 py-2 text-right align-middle text-xs tabular-nums text-[var(--text-2)] lg:table-cell">
        {typeof event.durationMs === 'number' ? formatDuration(event.durationMs) : '—'}
      </td>
      <td className="hidden px-2 py-2 text-right align-middle text-xs tabular-nums text-[var(--text-2)] lg:table-cell">
        {tokenTotal(event) > 0 ? formatCount(tokenTotal(event)) : '—'}
      </td>
      <td className="px-2 py-2 align-middle">
        <ActivityStatusPill outcome={outcome} />
      </td>
      <td className="whitespace-nowrap px-2 py-2 text-right align-middle text-[11.5px] tabular-nums text-[var(--text-3)]">
        {formatActivityTime(event.createdAt)}
      </td>
    </tr>
  );
}
