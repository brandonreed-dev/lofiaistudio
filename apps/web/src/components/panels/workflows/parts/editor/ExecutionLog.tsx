import type { WorkflowRun } from '@lofiaistudio/shared';
import { runStatusLabel } from '../../workflowEditorHelpers';

interface ExecutionLogProps {
  open: boolean;
  lines: string[];
  /** The run the lines describe, or `null` when nothing has run yet. */
  run: WorkflowRun | null;
  onClose: () => void;
}

/**
 * The execution log drawer from the mock.
 *
 * It is deliberately not a live tail: the API returns a run record, not a
 * progress stream, so the lines are derived from the newest run and the footer
 * says so. Nodes with no recorded output read "no output recorded" instead of
 * being dressed up as progress.
 */
export function ExecutionLog({ open, lines, run, onClose }: ExecutionLogProps) {
  if (!open) return null;

  return (
    <div
      data-testid="execution-log-drawer"
      className="absolute bottom-[70px] left-3 right-3 z-10 flex h-[150px] flex-col overflow-hidden rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] shadow-[var(--shadow-lg)]"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border-c)] px-3.5 py-1.5">
        <b className="text-xs font-semibold text-[var(--text-0)]">Executions</b>
        {run && <span className="text-[11px] text-[var(--text-3)]">{runStatusLabel(run.status)}</span>}
        <span className="flex-1" />
        <button
          type="button"
          aria-label="Close executions"
          onClick={onClose}
          className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          ✕
        </button>
      </div>
      <pre
        data-testid="execution-log"
        className="m-0 flex-1 overflow-auto whitespace-pre-wrap px-3.5 py-2.5 font-mono text-[12px] leading-[1.6] text-[var(--text-1)]"
      >
        {lines.length > 0 ? lines.join('\n') : 'No executions yet. Press Execute workflow.'}
      </pre>
      <div className="shrink-0 border-t border-[var(--border-c)] px-3.5 py-1 text-[11px] text-[var(--text-3)]">
        Derived from the last run record — not a live tail.
      </div>
    </div>
  );
}
