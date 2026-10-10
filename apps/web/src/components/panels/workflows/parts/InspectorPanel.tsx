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
  const liveNode = selectedNode ? (nodes.find((n) => n.id === selectedNode.id) ?? null) : null;
  const nodeConfig = liveNode?.data?.config as Record<string, unknown> | undefined;
  const nodeType = liveNode?.data?.nodeType as string | undefined;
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

  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Inspector</div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(124,92,255,0.2)] bg-[rgba(124,92,255,0.12)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
          {workflow.name}
        </span>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {selectedNode ? (
          <>
            <Field label="Node label">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={selectedNode.data.label as string}
                onChange={(e) => updateNodeLabel(e.target.value)}
              />
            </Field>
            <Field label="Type">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                value={selectedNode.data.nodeType as string}
                readOnly
              />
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
          <div className="p-4 text-center text-[13px] text-[var(--text-2)]">
            Select a node to inspect its properties
          </div>
        )}
        <div className="flex gap-1.5">
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] flex-1"
            onClick={onRun}
          >
            <Play />
            Run
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onSave}
            disabled={saving}
          >
            <Save size={14} />
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
            onClick={onExport}
          >
            <Download size={14} />
            Export
          </button>
        </div>
        <div className="text-center text-[11px] text-[var(--text-3)]">
          {nodes.length} nodes · {edges.length} connections
        </div>
      </div>
    </div>
  );
}
