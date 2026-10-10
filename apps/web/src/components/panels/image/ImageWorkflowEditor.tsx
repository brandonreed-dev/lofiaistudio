import { useEffect, useState } from 'react';
import type { Workflow as WorkflowType, WorkflowNode, WorkflowEdge } from '@lofiaistudio/shared';
import {
  ReactFlow,
  MiniMap,
  Controls,
  useNodesState,
  useEdgesState,
  addEdge,
  type Connection,
  type Node,
  type Edge,
  type NodeProps,
  type NodeTypes,
  type ReactFlowInstance,
  Handle,
  Position,
} from '@xyflow/react';
import { MousePointer, Save, Trash2 } from 'lucide-react';

function ImgNodeComponent({ data, selected }: NodeProps) {
  return (
    <div
      className={`relative w-[180px] cursor-move select-none rounded-[10px] border-[1.5px] bg-[var(--bg-2)] text-xs transition-colors hover:border-[var(--accent)] ${selected ? 'border-[var(--accent)] shadow-[0_0_0_3px_rgba(124,92,255,0.2)]' : 'border-[var(--border-strong)] shadow-[var(--shadow-md)]'}`}
    >
      <div className="flex items-center gap-1.5 rounded-t-lg border-b border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-2 font-semibold text-white [&>svg]:h-3 [&>svg]:w-3">
        <span className="text-[11px] opacity-70">🖼</span>
        {data.label as string}
      </div>
      <div className="px-2.5 py-2 text-[11.5px] text-[var(--text-1)]">{data.nodeType as string}</div>
      <Handle
        type="target"
        position={Position.Left}
        className="absolute -left-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-4)]"
      />
      <Handle
        type="source"
        position={Position.Right}
        className="absolute -right-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-4)]"
      />
    </div>
  );
}

const nodeTypes: NodeTypes = { workflowNode: ImgNodeComponent };

function wfToFlow(wf: WorkflowType): { nodes: Node[]; edges: Edge[] } {
  return {
    nodes: wf.nodes.map((n) => ({
      id: n.id,
      type: 'workflowNode',
      position: { x: n.x, y: n.y },
      data: { label: n.label, nodeType: n.type, config: n.config },
    })),
    edges: wf.edges.map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      type: 'smoothstep',
      animated: false,
      style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
    })),
  };
}

export function ImageWorkflowEditor({
  workflow,
  onSave,
}: {
  workflow: WorkflowType;
  onSave: (id: string, payload: Partial<WorkflowType>) => Promise<unknown>;
}) {
  const { nodes: initNodes, edges: initEdges } = wfToFlow(workflow);
  const [nodes, setNodes, onNodesChange] = useNodesState(initNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initEdges);
  const [_rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const { nodes: n, edges: e } = wfToFlow(workflow);
    setNodes(n);
    setEdges(e);
    setSelectedNode(null);
  }, [workflow.id, setNodes, setEdges]);

  const onConnect = (params: Connection) =>
    setEdges((eds) =>
      addEdge({ ...params, type: 'smoothstep', style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 } }, eds),
    );

  const handleSave = async () => {
    setSaving(true);
    const updatedNodes: WorkflowNode[] = nodes.map((n) => ({
      id: n.id,
      type: n.data.nodeType as string as WorkflowNode['type'],
      label: n.data.label as string,
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
      config: (n.data.config as Record<string, unknown>) ?? {},
    }));
    const updatedEdges: WorkflowEdge[] = edges.map((e) => ({ id: e.id, from: e.source, to: e.target }));
    try {
      await onSave(workflow.id, { nodes: updatedNodes, edges: updatedEdges });
    } catch (err) {
      console.error('Failed to save image workflow:', err);
    }
    setSaving(false);
  };

  const onNodeClick = (_: React.MouseEvent, node: Node) => setSelectedNode(node);
  const onPaneClick = () => setSelectedNode(null);
  const deleteSelectedNode = () => {
    if (!selectedNode) return;
    setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
    setEdges((eds) => eds.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
    setSelectedNode(null);
  };

  return (
    <div>
      <div className="absolute left-3 top-3 z-10 flex gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-1 backdrop-blur">
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Select"
        >
          <MousePointer size={14} />
        </button>
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Delete selected"
          onClick={deleteSelectedNode}
          disabled={!selectedNode}
        >
          <Trash2 size={14} />
        </button>
        <button
          className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
          title="Save"
          onClick={handleSave}
          disabled={saving}
        >
          <Save size={14} />
        </button>
      </div>
      <div className="h-[400px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onInit={setRfInstance}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          nodeTypes={nodeTypes}
          fitView
          deleteKeyCode={['Backspace', 'Delete']}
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
  );
}
