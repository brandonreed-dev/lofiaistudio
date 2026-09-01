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
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title"><Globe size={14} />Marketplace</div>
        <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{workflows.length} available</span>
      </div>
      <table className="orch-table">
        <thead>
          <tr>
            <th>Workflow</th>
            <th>Category</th>
            <th>Nodes</th>
            <th>Description</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {workflows.map((workflow) => (
            <tr key={workflow.id}>
              <td><strong style={{ fontSize: 12.5 }}>{workflow.name}</strong></td>
              <td><span className="orch-chip blue">{workflow.category}</span></td>
              <td>{workflow.nodeCount}</td>
              <td style={{ color: 'var(--text-2)', fontSize: 12.5 }}>{workflow.description}</td>
              <td><button className="orch-btn xs" onClick={() => onInstall(workflow.id)}>Install</button></td>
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
    <div className="orch-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14 }}>
      {Array.from(categoryCounts.entries()).map(([category, count]) => (
        <div
          className="orch-card"
          key={category}
          style={{ padding: 20, cursor: 'pointer' }}
          onClick={() => onSelect(category)}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="orch-chip blue">{category}</span>
            <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-1)' }}>{count}</span>
          </div>
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-2)' }}>
            {count} workflow{count !== 1 ? 's' : ''} installed
          </div>
        </div>
      ))}
      {categoryCounts.size === 0 && (
        <div className="orch-card" style={{ padding: 32, textAlign: 'center', color: 'var(--text-2)' }}>
          No workflows installed yet.
        </div>
      )}
    </div>
  );
}

export function AllWorkflowsList({
  workflows, categoryFilter, categories, onCategoryChange, onEdit, onRun, onExport, onImport,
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
      <div className="orch-card" style={{ padding: '48px 32px', textAlign: 'center', color: 'var(--text-2)' }}>
        <div style={{ marginBottom: 16, fontWeight: 600 }}>No workflows match this category</div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <button className="orch-btn" onClick={onImport}><Upload size={14} />Import JSON</button>
        </div>
      </div>
    );
  }

  return (
    <div className="orch-card">
      <div className="orch-card-header">
        <div className="orch-card-title"><Workflow size={14} />Installed workflows</div>
        <select className="orch-select" value={categoryFilter} onChange={(e) => onCategoryChange(e.target.value)} style={{ width: 190 }}>
          {categories.map((category) => <option key={category}>{category}</option>)}
        </select>
      </div>
      <div className="orch-list">
        {workflows.map((wf) => (
          <div className="orch-row" key={wf.id}>
            <div className="orch-row-icon"><Workflow size={14} /></div>
            <div className="orch-row-main">
              <div className="orch-row-title">
                {wf.name}
                <span className="orch-chip blue" style={{ marginLeft: 6 }}>{workflowCategory(wf)}</span>
                <span className={`orch-chip ${wf.enabled ? 'green' : 'amber'}`} style={{ marginLeft: 6 }}>{wf.enabled ? 'enabled' : 'paused'}</span>
                {wf.description.startsWith('Converted from') && (
                  <span className="orch-chip purple" style={{ marginLeft: 4 }}>converted</span>
                )}
              </div>
              <div className="orch-row-sub">{wf.description}</div>
            </div>
            <button className="orch-btn xs" onClick={() => onRun(wf.id)}><Play size={12} />Run</button>
            <button className="orch-btn xs ghost" onClick={() => onEdit(wf.id)}>Edit</button>
            <button className="orch-icon-btn" title="Export" onClick={() => onExport(wf)}><Download size={13} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}