import { TASK_PRIORITIES_TABLE } from '../../taskCatalog';

/**
 * The card's compact severity mark (`!!!`, `!!`, `!`, `–`).
 *
 * The colour is a data colour (the priority's identity), so it is inline rather than a
 * theme token; the label is exposed as the title and as `aria-label` text so the mark
 * is not the only signal.
 */
export function TaskPriorityMark({ priority }: { priority: string }) {
  const def = TASK_PRIORITIES_TABLE.find((entry) => entry.id === priority);
  if (!def) return null;

  return (
    <span className="shrink-0 text-xs font-extrabold" style={{ color: def.color }} title={def.label}>
      <span aria-hidden="true">{def.mark}</span>
      <span className="sr-only">{def.label} priority</span>
    </span>
  );
}
