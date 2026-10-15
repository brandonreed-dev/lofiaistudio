import { Globe } from 'lucide-react';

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
            <th
              className="border-b border-[var(--border-c)] px-3.5 py-2.5 text-left text-[11.5px] font-semibold uppercase tracking-[0.05em] text-[var(--text-2)]"
              aria-label="Actions"
            />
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
        <button
          type="button"
          className="cursor-pointer rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5 text-left transition-colors"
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
        </button>
      ))}
      {categoryCounts.size === 0 && (
        <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors p-8 text-center text-[var(--text-2)]">
          No workflows installed yet.
        </div>
      )}
    </div>
  );
}
