import { Field } from '@/components/ui/field';
import { refreshCollections } from '@/lib/queries/collections';
import { useWorkflowRuns } from '@/lib/queries/collections';
import { useEffect, useState } from 'react';
import type { WorkflowRun } from '@lofiaistudio/shared';
import { Play } from 'lucide-react';

/** Run-history list with auto-refresh polling and a selectable detail pane. */
export function RunListWithPolling() {
  const { data: workflowRuns = [] } = useWorkflowRuns();
  const [selectedRun, setSelectedRun] = useState<WorkflowRun | null>(null);

  // Poll every 5 seconds while the runs tab is active
  useEffect(() => {
    const interval = setInterval(() => void refreshCollections(), 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className={`grid gap-3.5 ${selectedRun ? 'grid-cols-[1fr_320px]' : ''}`}>
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Run history</div>
          <span className="text-xs text-[var(--text-2)]">{workflowRuns.length} total · auto-refreshing</span>
        </div>
        <div className="flex flex-col">
          {workflowRuns.length === 0 && (
            <div className="p-8 text-center text-[var(--text-2)]">
              No runs yet. Click "Run" in the editor to start one.
            </div>
          )}
          {workflowRuns.map((run) => (
            <div
              className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors hover:bg-[var(--bg-2)] last:border-b-0"
              key={run.id}
              onClick={() => setSelectedRun(selectedRun?.id === run.id ? null : run)}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
                <Play size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                  {run.workflowName}
                  <span
                    className={`${run.status === 'failed' ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--red)]' : run.status === 'completed' ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]' : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'} ml-1.5`}
                  >
                    {run.status}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                  {run.error ?? `Triggered by ${run.trigger}`}
                </div>
              </div>
              <div className="shrink-0 text-xs text-[var(--text-2)]">{new Date(run.startedAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>

      {selectedRun && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
          <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
              Run details
            </div>
            <span
              className={
                selectedRun.status === 'failed'
                  ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--red)]'
                  : selectedRun.status === 'completed'
                    ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]'
                    : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'
              }
            >
              {selectedRun.status}
            </span>
          </div>
          <div className="flex flex-col gap-3 p-4">
            <Field label="Workflow">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={selectedRun.workflowName}
                readOnly
              />
            </Field>
            <Field label="Trigger">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={selectedRun.trigger}
                readOnly
              />
            </Field>
            <Field label="Started">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={new Date(selectedRun.startedAt).toLocaleString()}
                readOnly
              />
            </Field>
            {selectedRun.completedAt && (
              <Field label="Completed">
                <input
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                  value={new Date(selectedRun.completedAt).toLocaleString()}
                  readOnly
                />
              </Field>
            )}
            {selectedRun.error && (
              <Field label="Error">
                <textarea
                  className={`w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors text-[var(--red)]`}
                  rows={3}
                  value={selectedRun.error}
                  readOnly
                />
              </Field>
            )}
            {selectedRun.output && Object.keys(selectedRun.output).length > 0 && (
              <Field label="Output">
                <textarea
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 font-mono text-[11px] text-[var(--text-0)] outline-none transition-colors"
                  rows={8}
                  value={JSON.stringify(selectedRun.output, null, 2)}
                  readOnly
                />
              </Field>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
