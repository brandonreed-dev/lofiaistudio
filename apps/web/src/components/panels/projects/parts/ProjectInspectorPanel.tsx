import { useCallback } from 'react';
import type { Node, Edge } from '@xyflow/react';
import type { Project, ProjectNodeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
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
  const liveNode = selectedNode ? (nodes.find((n) => n.id === selectedNode.id) ?? null) : null;
  const nodeConfig = liveNode?.data?.config as Record<string, unknown> | undefined;
  const nodeType = liveNode?.data?.nodeType as ProjectNodeType | undefined;
  const selectedNodeId = liveNode?.id ?? null;

  const updateNodeLabel = useCallback(
    (label: string) => {
      if (!selectedNodeId) return;
      onNodesChange((nds) => nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, label } } : n)));
    },
    [selectedNodeId, onNodesChange],
  );

  const updateConfig = useCallback(
    (key: string, value: unknown) => {
      if (!selectedNodeId) return;
      onNodesChange((nds) =>
        nds.map((n) =>
          n.id === selectedNodeId
            ? {
                ...n,
                data: { ...n.data, config: { ...((n.data.config as Record<string, unknown>) ?? {}), [key]: value } },
              }
            : n,
        ),
      );
    },
    [selectedNodeId, onNodesChange],
  );

  const removeConfigKey = useCallback(
    (key: string) => {
      if (!selectedNodeId) return;
      onNodesChange((nds) =>
        nds.map((n) => {
          if (n.id !== selectedNodeId) return n;
          const config = { ...((n.data.config as Record<string, unknown>) ?? {}) };
          delete config[key];
          return { ...n, data: { ...n.data, config } };
        }),
      );
    },
    [selectedNodeId, onNodesChange],
  );

  const envCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('environment')).length;
  const containerCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('container')).length;
  const resourceCount = nodes.filter((n) =>
    ['repo', 'database', 'vector.store', 'secrets'].includes(n.data.nodeType as string),
  ).length;

  const renderConfigFields = () => (
    <NodeConfigEditor
      {...defined('nodeType', nodeType)}
      {...defined('nodeConfig', nodeConfig)}
      updateConfig={updateConfig}
      removeConfigKey={removeConfigKey}
      selectedNode={selectedNode}
      onNodesChange={onNodesChange}
      agents={agents}
      workflows={workflows}
    />
  );

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">
          <Layers size={14} /> Inspector
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
          {project.name}
        </span>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {liveNode ? (
          <>
            <Field label="Node label">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={liveNode.data.label as string}
                onChange={(e) => updateNodeLabel(e.target.value)}
              />
            </Field>
            <Field label="Type">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={liveNode.data.nodeType as string}
                readOnly
              />
            </Field>
            {renderConfigFields()}
          </>
        ) : (
          <div className="p-4 text-center text-[13px] text-[var(--text-2)]">
            <div className="mb-3">
              <Layers size={32} className="opacity-30" />
            </div>
            Select a node to inspect its properties
            <br />
            or drag from the palette to add new ones.
          </div>
        )}
        <div className="flex gap-1.5">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] flex-1"
            onClick={onSave}
            disabled={saving}
          >
            <Save size={14} />
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
        <div className="text-center text-[11px] text-[var(--text-3)]">
          {nodes.length} nodes · {edges.length} connections
        </div>
        <div className="flex justify-center gap-2 text-center text-[11px] text-[var(--text-3)]">
          <span>
            {envCount} environment{envCount !== 1 ? 's' : ''}
          </span>
          <span>·</span>
          <span>
            {containerCount} container{containerCount !== 1 ? 's' : ''}
          </span>
          <span>·</span>
          <span>
            {resourceCount} resource{resourceCount !== 1 ? 's' : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
