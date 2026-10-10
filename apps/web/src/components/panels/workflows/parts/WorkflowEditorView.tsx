import { useRef, useState, useMemo, useEffect, useCallback } from 'react';
import {
  ReactFlow,
  addEdge,
  Connection,
  useNodesState,
  useEdgesState,
  ReactFlowInstance,
  Controls,
  MiniMap,
  type Node,
  type Edge,
} from '@xyflow/react';
import { MousePointer, Trash2, Maximize2, Save, Play } from 'lucide-react';
import type { Workflow as WorkflowType } from '@lofiaistudio/shared';
import { generateId, workflowToFlow } from '../workflowHelpers';
import { InspectorPanel } from './InspectorPanel';
import { PalettePanel } from './PalettePanel';
import { nodeTypes } from '../palette';

export function WorkflowEditorView({
  workflow,
  workflows,
  onRun,
  onSelect,
  onExport,
  onSave,
  saving,
}: {
  workflow: WorkflowType;
  workflows: WorkflowType[];
  onRun: () => void;
  onSelect: (id: string) => void;
  onExport: () => void;
  onSave: (workflow: WorkflowType, nodes: Node[], edges: Edge[]) => Promise<void>;
  saving: boolean;
}) {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);

  const { nodes: initialNodes, edges: initialEdges } = useMemo(() => workflowToFlow(workflow), [workflow]);
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);

  // Sync when workflow changes
  useEffect(() => {
    const { nodes: n, edges: e } = workflowToFlow(workflow);
    setNodes(n);
    setEdges(e);
    setSelectedNode(null);
  }, [workflow.id, setNodes, setEdges]);

  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            type: 'smoothstep',
            animated: false,
            style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
          },
          eds,
        ),
      );
    },
    [setEdges],
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
  }, []);

  const onDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const typeStr = event.dataTransfer.getData('application/reactflow');
      if (!typeStr || !reactFlowInstance) return;

      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const [nodeType, label] = typeStr.split('::');
      const newNode: Node = {
        id: generateId(),
        type: 'workflowNode',
        position,
        data: { label, nodeType, config: {} },
      };

      setNodes((nds) => nds.concat(newNode));
    },
    [reactFlowInstance, setNodes],
  );

  const deleteSelectedNode = useCallback(() => {
    if (selectedNode) {
      setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
      setEdges((eds) => eds.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
      setSelectedNode(null);
    }
  }, [selectedNode, setNodes, setEdges]);

  // Use refs to avoid stale closures in async callbacks
  const workflowRef = useRef(workflow);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  workflowRef.current = workflow;
  nodesRef.current = nodes;
  edgesRef.current = edges;

  const handleSave = useCallback(() => {
    onSave(workflowRef.current, nodesRef.current, edgesRef.current);
  }, [onSave]);

  const handleRun = useCallback(() => {
    // Save before running using refs for latest values
    onSave(workflowRef.current, nodesRef.current, edgesRef.current).then(() => onRun());
  }, [onSave, onRun]);

  return (
    <div className="grid grid-cols-[220px_1fr_280px] gap-3.5">
      {/* Node palette */}
      <PalettePanel
        workflows={workflows}
        selectedId={workflow.id}
        onSelect={onSelect}
        onAddNode={(type, label, config) => {
          // Calculate position: cascade from last node or center
          const lastNode = nodes.length > 0 ? nodes[nodes.length - 1] : null;
          const pos = lastNode ? { x: lastNode.position.x + 220, y: lastNode.position.y } : { x: 300, y: 60 };
          // Wrap around if going off canvas
          const finalPos = pos.x > 700 ? { x: 60, y: pos.y + 100 } : pos;
          const newNode: Node = {
            id: generateId(),
            type: 'workflowNode',
            position: finalPos,
            data: { label, nodeType: type, config: config ?? {} },
          };
          setNodes((nds) => nds.concat(newNode));
        }}
      />

      {/* React Flow canvas */}
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors relative overflow-hidden">
        <div className="absolute left-3 top-3 z-10 flex gap-1 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-1 backdrop-blur">
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Select (click nodes)"
            onClick={() => {}}
          >
            <MousePointer size={14} />
          </button>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Delete selected node"
            onClick={deleteSelectedNode}
            disabled={!selectedNode}
          >
            <Trash2 size={14} />
          </button>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Auto-layout"
            onClick={() => {
              // Auto-arrange nodes in a vertical layout
              if (nodes.length === 0) return;
              const sorted = [...nodes].sort((a, b) => {
                const aTrigger = (a.data.nodeType as string)?.startsWith('trigger') ? 0 : 1;
                const bTrigger = (b.data.nodeType as string)?.startsWith('trigger') ? 0 : 1;
                return aTrigger - bTrigger || a.position.x - b.position.x;
              });
              setNodes(
                sorted.map((n, i) => ({
                  ...n,
                  position: { x: 40 + Math.floor(i / 8) * 220, y: 40 + (i % 8) * 100 },
                })),
              );
            }}
          >
            <Maximize2 size={14} />
          </button>
          <div className="flex-1" />
          <span className="mr-3 text-[11px] text-[var(--text-3)]">
            {nodes.length} node{nodes.length !== 1 ? 's' : ''} Â· {edges.length} edge{edges.length !== 1 ? 's' : ''}
          </span>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Save"
            onClick={handleSave}
          >
            <Save size={14} />
          </button>
          <button
            className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            title="Run workflow"
            onClick={handleRun}
          >
            <Play size={14} />
          </button>
        </div>
        <div ref={reactFlowWrapper}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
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

      {/* Inspector */}
      <InspectorPanel
        workflow={workflow}
        selectedNode={selectedNode}
        nodes={nodes}
        edges={edges}
        onNodesChange={setNodes}
        onExport={onExport}
        onSave={handleSave}
        onRun={handleRun}
        saving={saving}
      />
    </div>
  );
}
