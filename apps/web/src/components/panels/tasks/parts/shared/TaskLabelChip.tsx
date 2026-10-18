import { TASK_LABELS } from '../../taskCatalog';

/** A label pill. Unknown labels still render, so an imported card keeps its text. */
export function TaskLabelChip({ label }: { label: string }) {
  const color = TASK_LABELS[label] ?? 'var(--text-2)';

  return (
    <span
      className="mr-1 mb-1 inline-block rounded-full px-2 py-[1px] text-[11px] font-semibold"
      style={{ background: `${color}22`, color }}
    >
      {label}
    </span>
  );
}
