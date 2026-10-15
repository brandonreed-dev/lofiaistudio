import { Download, Plus, Upload } from 'lucide-react';
import { SubTab } from '@/components/ui/field';
import { useCollection, useWorkflowRuns } from '@/lib/queries/collections';
import { useWorkflowsStore } from '@/stores/workflowsStore';
import type { WorkflowTab } from '../types';

interface WorkflowHeaderProps {
  onExport: () => void;
  onImport: () => void;
  onNewWorkflow: () => void;
  /** Export is only offered while a workflow is open in the editor. */
  canExport: boolean;
}

const TABS: { tab: WorkflowTab; label: string }[] = [
  { tab: 'editor', label: 'Editor' },
  { tab: 'all', label: 'All workflows' },
  { tab: 'marketplace', label: 'Marketplace' },
  { tab: 'categories', label: 'Categories' },
  { tab: 'runs', label: 'Runs' },
  { tab: 'triggers', label: 'Triggers' },
  { tab: 'versions', label: 'Versions' },
];

/**
 * The panel's top bar: the title, the tab strip with live counts, and the
 * Export / Import / New workflow actions.
 *
 * It reads its own counts from the queries so the panel root stays a thin
 * orchestrator (`docs/panel-refactor-pattern.md`) — the mock's hard-coded `14`
 * and `1488` are the real collection sizes here.
 */
export function WorkflowHeader({ onExport, onImport, onNewWorkflow, canExport }: WorkflowHeaderProps) {
  const tab = useWorkflowsStore((s) => s.tab);
  const setTab = useWorkflowsStore((s) => s.setTab);
  const { data: workflows = [] } = useCollection('workflows');
  const { data: runs = [] } = useWorkflowRuns();

  const counts: Partial<Record<WorkflowTab, number>> = {
    all: workflows.length,
    runs: runs.length,
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.015em]">Workflows</h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--text-2)]">
            Visual node graphs that chain skills, models, and logic. ComfyUI-style for everything.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canExport && tab === 'editor' && (
            <button
              type="button"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={onExport}
            >
              <Download size={14} />
              Export
            </button>
          )}
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
            onClick={onImport}
          >
            <Upload size={14} />
            Import
          </button>
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={onNewWorkflow}
          >
            <Plus size={14} />
            New workflow
          </button>
        </div>
      </div>

      <div className="mb-4 flex gap-0.5 border-b border-[var(--border-c)]">
        {TABS.map(({ tab: value, label }) => (
          <SubTab key={value} active={tab === value} onClick={() => setTab(value)}>
            {label}
            {counts[value] !== undefined && (
              <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-px text-[11px] font-semibold text-[var(--text-2)]">
                {counts[value]}
              </span>
            )}
          </SubTab>
        ))}
      </div>
    </>
  );
}
