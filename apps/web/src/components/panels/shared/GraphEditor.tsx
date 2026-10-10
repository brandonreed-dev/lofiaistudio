import React, { useCallback, useState } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  type Connection,
  type Node,
  type Edge,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

export type GraphNodeType = {
  type: string;
  label: string;
  category: 'input' | 'model' | 'skill' | 'output' | 'logic' | 'environment' | 'container' | 'resource' | 'compute';
  icon?: string;
  color?: string;
  fields?: Array<{ key: string; label: string; type: 'text' | 'number' | 'select' | 'secret-ref'; options?: string[] }>;
};

export type GraphEditorProps<TNode extends Node, TEdge extends Edge> = {
  title: string;
  nodes: TNode[];
  edges: TEdge[];
  onNodesChange: React.Dispatch<React.SetStateAction<TNode[]>>;
  onEdgesChange: React.Dispatch<React.SetStateAction<TEdge[]>>;
  nodeTypes: NodeTypes;
  paletteSections: Array<{ title: string; items: GraphNodeType[] }>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSave: () => Promise<void>;
  onExport: () => void;
  saving: boolean;
  validateConnection?: (connection: Connection, nodes: TNode[]) => string | null;
};

export function GraphEditor<TNode extends Node, TEdge extends Edge>({
  title,
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  nodeTypes,
  paletteSections,
  selectedId,
  onSelect,
  onSave,
  onExport,
  saving,
  validateConnection,
}: GraphEditorProps<TNode, TEdge>) {
  const reactFlowWrapper = React.useRef<HTMLDivElement>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);

  const onConnect = useCallback(
    (params: Connection) => {
      const error = validateConnection?.(params, nodes as TNode[]);
      if (error) {
        console.warn('Connection blocked:', error);
        return;
      }
      const edge = {
        ...params,
        animated: false,
        style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
      } as unknown as TEdge;
      onEdgesChange((eds) => [...eds, edge]);
    },
    [nodes, onEdgesChange, validateConnection],
  );

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      onSelect(node.id ?? '');
    },
    [onSelect],
  );

  const onPaneClick = useCallback(() => {
    onSelect('');
  }, [onSelect]);

  const onDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const typeStr = event.dataTransfer.getData('application/reactflow');
      if (!typeStr || !reactFlowInstance) return;

      const position = reactFlowInstance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const [nodeType, label] = typeStr.split('::');
      const newNode: Node = {
        id: `node-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 9)}`,
        type: 'graphNode',
        position,
        data: { label, nodeType, config: {} },
      };
      onNodesChange((nds) => nds.concat(newNode as TNode));
    },
    [reactFlowInstance, onNodesChange],
  );

  return (
    <div className="grid grid-cols-[220px_1fr_280px] gap-3.5">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Node palette</div>
        </div>
        <div className="p-2">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors mb-2"
            disabled
          >
            <option>{title}</option>
          </select>
          {paletteSections.map((section) => (
            <div key={section.title} className="px-1 pb-1 pt-2 text-[10.5px] font-bold uppercase text-[var(--text-3)]">
              {section.title}
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors overflow-hidden">
        <div className="absolute left-3 top-3 z-10 flex gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-1 backdrop-blur">
          <span className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">{title}</span>
          <div className="ml-auto flex gap-2">
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
              onClick={onExport}
            >
              <span className="text-xs">Export</span>
            </button>
            <button
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              onClick={onSave}
              disabled={saving}
            >
              <span className="text-xs">Save</span>
            </button>
          </div>
        </div>
        <div ref={reactFlowWrapper} className="h-[500px]">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange as any}
            onEdgesChange={onEdgesChange as any}
            onConnect={onConnect}
            onInit={setReactFlowInstance}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onNodeClick={onNodeClick}
            onPaneClick={onPaneClick}
            nodeTypes={nodeTypes}
            fitView
            deleteKeyCode={['Backspace', 'Delete']}
            selectionKeyCode="Shift"
            multiSelectionKeyCode="Control"
            snapToGrid
            snapGrid={[20, 20]}
          >
            <Controls showInteractive={false} />
            <MiniMap
              nodeStrokeColor="var(--border-strong)"
              nodeColor="var(--bg-4)"
              maskColor="rgba(0,0,0,0.35)"
              className="rounded-md border border-[var(--border-c)]"
            />
          </ReactFlow>
        </div>
      </div>

      <Inspector selectedId={selectedId} nodes={nodes} onNodesChange={onNodesChange} />
    </div>
  );
}

function Inspector<TNode extends Node>({
  selectedId,
  nodes,
  onNodesChange,
}: {
  selectedId: string | null;
  nodes: TNode[];
  onNodesChange: React.Dispatch<React.SetStateAction<TNode[]>>;
}) {
  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const updateNodeData = useCallback(
    (key: string, value: unknown) => {
      if (!selected) return;
      onNodesChange(
        (nds) =>
          (nds as Node[]).map((n) =>
            n.id === selected.id ? { ...n, data: { ...(n.data as Record<string, unknown>), [key]: value } } : n,
          ) as TNode[],
      );
    },
    [selected, onNodesChange],
  );

  if (!selected) {
    return (
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Inspector</div>
        </div>
        <div className="p-4 text-center text-[13px] text-[var(--text-2)]">Select a node to inspect its properties</div>
      </div>
    );
  }

  const data = selected.data as Record<string, unknown>;
  return (
    <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors h-fit">
      <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:text-[var(--text-2)]">Inspector</div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div>
          <label className="text-xs font-semibold text-[var(--text-1)]">Label</label>
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={(data.label as string) ?? ''}
            onChange={(e) => updateNodeData('label', e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-[var(--text-1)]">Type</label>
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={(data.nodeType as string) ?? ''}
            readOnly
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-[var(--text-1)]">Config (JSON)</label>
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 font-mono text-[11px] text-[var(--text-0)] outline-none transition-colors"
            rows={10}
            value={JSON.stringify((data.config as Record<string, unknown>) ?? {}, null, 2)}
            onChange={(e) => {
              try {
                const parsed = JSON.parse(e.target.value);
                updateNodeData('config', parsed);
              } catch {
                /* ignore invalid JSON */
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
