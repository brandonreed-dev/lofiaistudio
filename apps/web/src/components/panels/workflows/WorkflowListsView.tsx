import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { Download, Globe, Play, Upload, Workflow } from 'lucide-react';
import { workflowCategory } from './workflowHelpers';

type MarketplaceWorkflow = { id: string; name: string; category: string; description: string; nodeCount: number };

export function MarketplaceWorkflowsList({
  workflows,
  onInstall,
}: {
  workflows: MarketplaceWorkflow[];
  onInstall: (id: string) => void;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Globe size={14} />
          Marketplace
        </div>
        <span className="text-xs text-[var(--text-2)]">{workflows.length} available</span>
      </div>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]">
              Workflow
            </th>
            <th className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]">
              Category
            </th>
            <th className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]">
              Nodes
            </th>
            <th className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]">
              Description
            </th>
            <th className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]" />
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-0">
          {workflows.map((workflow) => (
            <tr key={workflow.id} className="hover:bg-[var(--bg-2)]">
              <td className="border-b border-[var(--border-c)] px-3.5 py-3 align-middle">
                <strong className="text-[12.5px]">{workflow.name}</strong>
              </td>
              <td className="border-b border-[var(--border-c)] px-3.5 py-3 align-middle">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
                  {workflow.category}
                </span>
              </td>
              <td className="border-b border-[var(--border-c)] px-3.5 py-3 align-middle">{workflow.nodeCount}</td>
              <td className="border-b border-[var(--border-c)] px-3.5 py-3 align-middle text-[12.5px] text-[var(--text-2)]">
                {workflow.description}
              </td>
              <td className="border-b border-[var(--border-c)] px-3.5 py-3 align-middle">
                <button
                  className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                  onClick={() => onInstall(workflow.id)}
                >
                  Install
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WorkflowCategoriesView({
  categoryCounts,
  onSelect,
}: {
  categoryCounts: Map<string, number>;
  onSelect: (category: string) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5">
      {Array.from(categoryCounts.entries()).map(([category, count]) => (
        <div
          className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors cursor-pointer p-5"
          key={category}
          onClick={() => onSelect(category)}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)]">
              {category}
            </span>
            <span className="text-[22px] font-bold text-[var(--text-1)]">{count}</span>
          </div>
          <div className="mt-2 text-xs text-[var(--text-2)]">
            {count} workflow{count !== 1 ? 's' : ''} installed
          </div>
        </div>
      ))}
      {categoryCounts.size === 0 && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
          No workflows installed yet.
        </div>
      )}
    </div>
  );
}

export function AllWorkflowsList({
  workflows,
  categoryFilter,
  categories,
  onCategoryChange,
  onEdit,
  onRun,
  onExport,
  onImport,
}: {
  workflows: WorkflowType[];
  categoryFilter: string;
  categories: string[];
  onCategoryChange: (category: string) => void;
  onEdit: (id: string) => void;
  onRun: (id: string) => void;
  onExport: (wf: WorkflowType) => void;
  onImport: () => void;
}) {
  if (workflows.length === 0) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors px-8 py-12 text-center text-[var(--text-2)]">
        <div className="mb-4 font-semibold">No workflows match this category</div>
        <div className="flex justify-center gap-2">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onImport}
          >
            <Upload size={14} />
            Import JSON
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Workflow size={14} />
          Installed workflows
        </div>
        <select
          className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors w-[190px]"
          value={categoryFilter}
          onChange={(e) => onCategoryChange(e.target.value)}
        >
          {categories.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col">
        {workflows.map((wf) => (
          <div
            className="flex cursor-pointer items-center gap-3 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0"
            key={wf.id}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)]">
              <Workflow size={14} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                {wf.name}
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--blue)] ml-1.5">
                  {workflowCategory(wf)}
                </span>
                <span
                  className={`${wf.enabled ? 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--green)]' : 'inline-flex items-center gap-1.5 rounded-full border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]'} ml-1.5`}
                >
                  {wf.enabled ? 'enabled' : 'paused'}
                </span>
                {wf.description.startsWith('Converted from') && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] ml-1">
                    converted
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                {wf.description}
              </div>
            </div>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
              onClick={() => onRun(wf.id)}
            >
              <Play size={12} />
              Run
            </button>
            <button
              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              onClick={() => onEdit(wf.id)}
            >
              Edit
            </button>
            <button
              className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
              title="Export"
              onClick={() => onExport(wf)}
            >
              <Download size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
