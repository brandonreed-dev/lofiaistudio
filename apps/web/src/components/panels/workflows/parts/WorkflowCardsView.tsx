import { useMemo } from 'react';
import type { Workflow as WorkflowType, WorkflowRun } from '@lofiaistudio/shared';
import { Download, Play, Upload, Workflow } from 'lucide-react';
import { Select } from '@/components/ui/input';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import { workflowCategory } from '../workflowHelpers';
import { lastRunByWorkflow, runStatusLabel, workflowSummary } from '../workflowEditorHelpers';

interface WorkflowCardsViewProps {
  workflows: WorkflowType[];
  runs: WorkflowRun[];
  categoryFilter: string;
  categories: string[];
  onCategoryChange: (category: string) => void;
  onOpen: (id: string) => void;
  onRun: (id: string) => void;
  onExport: (workflow: WorkflowType) => void;
  onImport: () => void;
}

/**
 * All workflows, as the mock's card grid.
 *
 * "last run …" is the newest run the runs endpoint knows about — the panel never
 * invents a run time. Clicking a card opens that workflow in the editor, which is
 * what the mock's `data-open` does.
 */
export function WorkflowCardsView({
  workflows,
  runs,
  categoryFilter,
  categories,
  onCategoryChange,
  onOpen,
  onRun,
  onExport,
  onImport,
}: WorkflowCardsViewProps) {
  const latestRuns = useMemo(() => lastRunByWorkflow(runs), [runs]);
  const view = useWorkflowsStore((state) => state.view);

  const actionsFor = (workflow: WorkflowType) => (
    <>
      <button
        type="button"
        onClick={() => onRun(workflow.id)}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors"
      >
        <Play size={12} /> Run
      </button>
      <button
        type="button"
        onClick={() => onOpen(workflow.id)}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 text-xs font-semibold text-[var(--text-0)] transition-colors"
      >
        <Workflow size={12} /> Open
      </button>
      <button
        type="button"
        title="Export"
        aria-label={`Export ${workflow.name}`}
        onClick={() => onExport(workflow)}
        className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
      >
        <Download size={13} />
      </button>
    </>
  );

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="mr-auto text-[15px] font-semibold text-[var(--text-0)]">
          {workflows.length} workflow{workflows.length !== 1 ? 's' : ''}
        </h2>
        <Select
          aria-label="Filter by category"
          className="w-[190px]"
          value={categoryFilter}
          onChange={(event) => onCategoryChange(event.target.value)}
        >
          {categories.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </Select>
      </div>

      {workflows.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-8 py-12 text-center text-[var(--text-2)]">
          <div className="mb-4 font-semibold">No workflows match this category</div>
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onImport}
          >
            <Upload size={14} />
            Import JSON
          </button>
        </div>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
          {workflows.map((workflow) => {
            const { nodeCount } = workflowSummary(workflow);
            const lastRun = latestRuns.get(workflow.id);
            return (
              <div
                key={workflow.id}
                className="flex flex-col rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-4 transition-colors"
              >
                <div className="flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => onOpen(workflow.id)}
                    className="min-w-0 flex-1 cursor-pointer text-left text-[14px] font-semibold text-[var(--text-0)]"
                  >
                    <span className="block truncate">{workflow.name}</span>
                  </button>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      workflow.enabled
                        ? 'bg-[var(--green)]/15 text-[var(--green)]'
                        : 'bg-[var(--bg-3)] text-[var(--text-3)]'
                    }`}
                  >
                    {workflow.enabled ? 'Active' : 'Off'}
                  </span>
                </div>
                <div className="mt-1.5 line-clamp-2 text-[12.5px] text-[var(--text-2)]">{workflow.description}</div>
                <div className="mt-1 text-[12px] text-[var(--text-3)]">
                  {nodeCount} node{nodeCount !== 1 ? 's' : ''} · {workflowCategory(workflow)}
                  {lastRun
                    ? ` · last run ${runStatusLabel(lastRun.status)} ${new Date(lastRun.startedAt).toLocaleDateString()}`
                    : ' · never run'}
                </div>
                <div className="mt-3 flex gap-1.5">{actionsFor(workflow)}</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {workflows.map((workflow) => {
            const { nodeCount } = workflowSummary(workflow);
            const lastRun = latestRuns.get(workflow.id);
            return (
              <div
                key={workflow.id}
                className="flex flex-wrap items-center gap-3 rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] px-4 py-3"
              >
                <button
                  type="button"
                  onClick={() => onOpen(workflow.id)}
                  className="min-w-[180px] flex-1 cursor-pointer truncate text-left text-[13.5px] font-semibold text-[var(--text-0)]"
                >
                  {workflow.name}
                </button>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    workflow.enabled
                      ? 'bg-[var(--green)]/15 text-[var(--green)]'
                      : 'bg-[var(--bg-3)] text-[var(--text-3)]'
                  }`}
                >
                  {workflow.enabled ? 'Active' : 'Off'}
                </span>
                <span className="text-[12px] text-[var(--text-3)]">
                  {nodeCount} node{nodeCount !== 1 ? 's' : ''} · {workflowCategory(workflow)}
                  {lastRun
                    ? ` · last run ${runStatusLabel(lastRun.status)} ${new Date(lastRun.startedAt).toLocaleDateString()}`
                    : ' · never run'}
                </span>
                <div className="ml-auto flex gap-1.5">{actionsFor(workflow)}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
