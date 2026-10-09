import { useCallback } from 'react';
import { useCollection } from '@/lib/queries/collections';
import type { Node, Edge } from '@xyflow/react';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Play, Save, Download } from 'lucide-react';
import { renderConfigFields } from './nodeConfigEditors';

export function InspectorPanel({
  workflow,
  selectedNode,
  nodes,
  edges,
  onNodesChange,
  onExport,
  onSave,
  onRun,
  saving,
}: {
  workflow: WorkflowType;
  selectedNode: Node | null;
  nodes: Node[];
  edges: Edge[];
  onNodesChange: React.Dispatch<React.SetStateAction<Node[]>>;
  onExport: () => void;
  onSave: () => void;
  onRun: () => void;
  saving: boolean;
}) {
  const { data: skills = [] } = useCollection('skills');
  const { data: allWorkflows = [] } = useCollection('workflows');
  // Derive the live node data from the nodes array to avoid stale references
  const liveNode = selectedNode ? nodes.find((n) => n.id === selectedNode.id) ?? null : null;
  const nodeConfig = liveNode?.data?.config as Record<string, unknown> | undefined;
  const nodeType = liveNode?.data?.nodeType as string | undefined;
  const selectedNodeId = liveNode?.id ?? null;

  const updateNodeLabel = useCallback((label: string) => {
    if (!selectedNodeId) return;
    onNodesChange((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId
          ? { ...n, data: { ...n.data, label } }
          : n,
      ),
    );
  }, [selectedNodeId, onNodesChange]);

  const updateConfig = useCallback((key: string, value: unknown) => {
    if (!selectedNodeId) return;
    onNodesChange((nds) =>
      nds.map((n) =>
        n.id === selectedNodeId
          ? { ...n, data: { ...n.data, config: { ...(n.data.config as Record<string, unknown> ?? {}), [key]: value } } }
          : n,
      ),
    );
  }, [selectedNodeId, onNodesChange]);

  const removeConfigKey = useCallback((key: string) => {
    if (!selectedNodeId) return;
    onNodesChange((nds) =>
      nds.map((n) => {
        if (n.id !== selectedNodeId) return n;
        const config = { ...(n.data.config as Record<string, unknown> ?? {}) };
        delete config[key];
        return { ...n, data: { ...n.data, config } };
      }),
    );
  }, [selectedNodeId, onNodesChange]);

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title">Inspector</div>
        <span className="orch-chip purple">{workflow.name}</span>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {selectedNode ? (
          <>
            <Field label="Node label">
              <input
                className="orch-input"
                value={selectedNode.data.label as string}
                onChange={(e) => updateNodeLabel(e.target.value)}
              />
            </Field>
            <Field label="Type">
              <input className="orch-input" value={selectedNode.data.nodeType as string} readOnly />
            </Field>
            {renderConfigFields({
              nodeType,
              nodeConfig,
              updateConfig,
              removeConfigKey,
              selectedNode,
              onNodesChange,
              skills,
              allWorkflows,
            })}
          </>
        ) : (
          <div style={{ color: 'var(--text-2)', fontSize: 13, textAlign: 'center', padding: 16 }}>
            Select a node to inspect its properties
          </div>
        )}
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="orch-btn primary" style={{ flex: 1 }} onClick={onRun}><Play />Run</button>
          <button className="orch-btn" onClick={onSave} disabled={saving}><Save size={14} />{saving ? 'Saving...' : 'Save'}</button>
          <button className="orch-btn" onClick={onExport}><Download size={14} />Export</button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center' }}>
          {nodes.length} nodes · {edges.length} connections
        </div>
      </div>
    </div>
  );
}
