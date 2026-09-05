import { useCallback } from 'react';
import type { Node, Edge } from '@xyflow/react';
import type { Project, ProjectNodeType } from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';
import { Layers, Save } from 'lucide-react';
import { NodeConfigEditor } from './NodeConfigEditors';

// ─── Inspector Panel ───────────────────────────────────────────────────────────

export function ProjectInspectorPanel({
  project,
  selectedNode,
  nodes,
  edges,
  onNodesChange,
  onSave,
  saving,
  agents,
  workflows,
}: {
  project: Project;
  selectedNode: Node | null;
  nodes: Node[];
  edges: Edge[];
  onNodesChange: React.Dispatch<React.SetStateAction<Node[]>>;
  onSave: () => void;
  saving: boolean;
  agents: { id: string; name: string }[];
  workflows: { id: string; name: string }[];
}) {
  const liveNode = selectedNode ? nodes.find((n) => n.id === selectedNode.id) ?? null : null;
  const nodeConfig = liveNode?.data?.config as Record<string, unknown> | undefined;
  const nodeType = liveNode?.data?.nodeType as ProjectNodeType | undefined;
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

  const envCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('environment')).length;
  const containerCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('container')).length;
  const resourceCount = nodes.filter((n) => ['repo', 'database', 'vector.store', 'secrets'].includes(n.data.nodeType as string)).length;

  const renderConfigFields = () => (
    <NodeConfigEditor
      nodeType={nodeType}
      nodeConfig={nodeConfig}
      updateConfig={updateConfig}
      removeConfigKey={removeConfigKey}
      selectedNode={selectedNode}
      onNodesChange={onNodesChange}
      agents={agents}
      workflows={workflows}
    />
  );

  return (
    <div className="orch-card" style={{ height: 'fit-content' }}>
      <div className="orch-card-header">
        <div className="orch-card-title"><Layers size={14} /> Inspector</div>
        <span className="orch-chip purple">{project.name}</span>
      </div>
      <div className="orch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {liveNode ? (
          <>
            <Field label="Node label">
              <input className="orch-input" value={liveNode.data.label as string} onChange={(e) => updateNodeLabel(e.target.value)} />
            </Field>
            <Field label="Type">
              <input className="orch-input" value={liveNode.data.nodeType as string} readOnly />
            </Field>
            {renderConfigFields()}
          </>
        ) : (
          <div style={{ color: 'var(--text-2)', fontSize: 13, textAlign: 'center', padding: 16 }}>
            <div style={{ marginBottom: 12 }}>
              <Layers size={32} style={{ opacity: 0.3 }} />
            </div>
            Select a node to inspect its properties<br />
            or drag from the palette to add new ones.
          </div>
        )}
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="orch-btn primary" style={{ flex: 1 }} onClick={onSave} disabled={saving}>
            <Save size={14} />{saving ? 'Saving...' : 'Save'}
          </button>
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center' }}>
          {nodes.length} nodes · {edges.length} connections
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center', display: 'flex', gap: 8, justifyContent: 'center' }}>
          <span>{envCount} environment{envCount !== 1 ? 's' : ''}</span>
          <span>·</span>
          <span>{containerCount} container{containerCount !== 1 ? 's' : ''}</span>
          <span>·</span>
          <span>{resourceCount} resource{resourceCount !== 1 ? 's' : ''}</span>
        </div>
      </div>
    </div>
  );
}
