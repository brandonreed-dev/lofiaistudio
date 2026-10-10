import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCollection } from '@/lib/queries/collections';
import type { Project, ProjectNode, ProjectEdge } from '@lofiaistudio/shared';
import {
  useNodesState,
  useEdgesState,
  addEdge,
  type Connection,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from '@xyflow/react';
import { projectNodeToFlow, flowToProjectNode, generateId } from '../parts/projectShared';

export function useProjectEditor(props: {
  project: Project;
  onSave: (project: Project, nodes: Node[], edges: Edge[]) => Promise<void>;
  saving: boolean;
}) {
  const { project, onSave, saving } = props;
  const { data: agents = [] } = useCollection('agents');
  const { data: workflows = [] } = useCollection('workflows');
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; node: Node } | null>(null);

  const flowNodes = useMemo(() => (project.nodes ?? []).map(projectNodeToFlow), [project.id, project.nodes]);
  const flowEdges = useMemo(
    () => (project.edges ?? []).map((e) => ({ id: e.id, source: e.from, target: e.to, type: 'smoothstep' }) as Edge),
    [project.id, project.edges],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(flowNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(flowEdges);

  const prevProjectIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevProjectIdRef.current !== project.id) {
      setNodes(flowNodes);
      setEdges(flowEdges);
      setSelectedNode(null);
      prevProjectIdRef.current = project.id;
    }
  }, [project.id, flowNodes, flowEdges, setNodes, setEdges]);

  const validateConnection = useCallback(
    (connection: Connection): string | null => {
      const sourceId = connection.source;
      const targetId = connection.target;
      if (!sourceId || !targetId) return 'Invalid connection';

      const src = nodes.find((n) => n.id === sourceId);
      const tgt = nodes.find((n) => n.id === targetId);
      if (!src || !tgt) return 'Node not found';

      const sourceType = src.data.nodeType as string | undefined;
      const targetType = tgt.data.nodeType as string | undefined;

      const sourceEnv = sourceType?.startsWith('environment')
        ? sourceType
        : src.data.parentId
          ? (nodes.find((n) => n.id === src.data.parentId)?.data.nodeType as string | undefined)
          : undefined;
      const targetEnv = targetType?.startsWith('environment')
        ? targetType
        : tgt.data.parentId
          ? (nodes.find((n) => n.id === tgt.data.parentId)?.data.nodeType as string | undefined)
          : undefined;

      if (sourceEnv && targetEnv && sourceEnv !== targetEnv) {
        return `Cross-environment connection blocked: ${sourceEnv} → ${targetEnv}`;
      }

      if (sourceType?.startsWith('environment') || targetType?.startsWith('environment')) {
        return 'Environments cannot be directly connected';
      }

      return null;
    },
    [nodes],
  );

  const onConnect = useCallback(
    (params: Connection) => {
      const error = validateConnection(params);
      if (error) {
        console.warn('Connection blocked:', error);
        return;
      }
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
    [setEdges, validateConnection],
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
        type: 'projectNode',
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

  const handleSave = useCallback(async () => {
    if (!project) return;
    const projectNodes: ProjectNode[] = nodes.map(flowToProjectNode);
    const projectEdges: ProjectEdge[] = edges.map((e) => ({ id: e.id, from: e.source, to: e.target }));
    const updatedProject = { ...project, nodes: projectNodes, edges: projectEdges };
    await onSave(updatedProject, nodes, edges);
  }, [project, nodes, edges, onSave]);

  const handleExport = useCallback(() => {
    const projectNodes: ProjectNode[] = nodes.map(flowToProjectNode);
    const projectEdges: ProjectEdge[] = edges.map((e) => ({ id: e.id, from: e.source, to: e.target }));
    const exportData = { ...project, nodes: projectNodes, edges: projectEdges };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [nodes, edges, project]);

  useEffect(() => {
    if (!showAddMenu) return;
    const handler = (e: MouseEvent) => {
      if (addMenuRef.current && e.target instanceof Node && !addMenuRef.current.contains(e.target)) {
        setShowAddMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showAddMenu]);

  const handleAddNode = (nodeType: string, label: string) => {
    const lastNode = nodes.length > 0 ? nodes[nodes.length - 1] : null;
    const pos = lastNode ? { x: lastNode.position.x + 220, y: lastNode.position.y } : { x: 300, y: 60 };
    const finalPos = pos.x > 700 ? { x: 60, y: pos.y + 100 } : pos;
    const newNode: Node = {
      id: generateId(),
      type: 'projectNode',
      position: finalPos,
      data: { label, nodeType, config: {} },
    };
    setNodes((nds) => nds.concat(newNode));
    setShowAddMenu(false);
  };

  const handleAutoLayout = useCallback(() => {
    if (nodes.length === 0) return;
    const sorted = [...nodes].sort((a, b) => {
      const rank = (t?: string) =>
        t?.startsWith('environment')
          ? 0
          : t?.startsWith('container')
            ? 1
            : t?.startsWith('service')
              ? 2
              : t?.startsWith('endpoint')
                ? 3
                : 4;
      return rank(a.data.nodeType as string) - rank(b.data.nodeType as string) || a.position.x - b.position.x;
    });
    setNodes(
      sorted.map((n, i) => ({
        ...n,
        position: { x: 40 + Math.floor(i / 6) * 280, y: 40 + (i % 6) * 140 },
      })),
    );
  }, [nodes, setNodes]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement).tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        deleteSelectedNode();
      }
      if (e.key === 'Escape') {
        setSelectedNode(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
        e.preventDefault();
        if (!selectedNode) return;
        const newNode: Node = {
          ...selectedNode,
          id: generateId(),
          position: { x: selectedNode.position.x + 40, y: selectedNode.position.y + 40 },
          data: { ...selectedNode.data },
        };
        setNodes((nds) => nds.concat(newNode));
        setSelectedNode(newNode);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [deleteSelectedNode, selectedNode, setNodes, setSelectedNode]);

  const handleNodeContextMenu = useCallback((e: React.MouseEvent, node: Node) => {
    e.preventDefault();
    setSelectedNode(node);
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const handler = () => setContextMenu(null);
    document.addEventListener('click', handler);
    document.addEventListener('contextmenu', handler);
    return () => {
      document.removeEventListener('click', handler);
      document.removeEventListener('contextmenu', handler);
    };
  }, [contextMenu]);

  const handleContextMenuDelete = () => {
    if (contextMenu) {
      setNodes((nds) => nds.filter((n) => n.id !== contextMenu.node.id));
      setEdges((eds) => eds.filter((e) => e.source !== contextMenu.node.id && e.target !== contextMenu.node.id));
      setSelectedNode(null);
    }
    setContextMenu(null);
  };

  const handleContextMenuDuplicate = () => {
    if (contextMenu) {
      const newNode: Node = {
        ...contextMenu.node,
        id: generateId(),
        position: { x: contextMenu.node.position.x + 40, y: contextMenu.node.position.y + 40 },
        data: { ...contextMenu.node.data },
      };
      setNodes((nds) => nds.concat(newNode));
      setSelectedNode(newNode);
    }
    setContextMenu(null);
  };

  const envCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('environment')).length;
  const containerCount = nodes.filter((n) => (n.data.nodeType as string)?.startsWith('container')).length;
  const resourceCount = nodes.filter((n) =>
    ['repo', 'database', 'vector.store', 'secrets'].includes(n.data.nodeType as string),
  ).length;

  return {
    project,
    agents,
    workflows,
    saving,
    reactFlowWrapper,
    reactFlowInstance,
    setReactFlowInstance,
    nodes,
    setNodes,
    edges,
    setEdges,
    onNodesChange,
    onEdgesChange,
    selectedNode,
    setSelectedNode,
    showAddMenu,
    setShowAddMenu,
    addMenuRef,
    contextMenu,
    onConnect,
    onNodeClick,
    onPaneClick,
    onDragOver,
    onDrop,
    deleteSelectedNode,
    handleSave,
    handleExport,
    handleAddNode,
    handleAutoLayout,
    handleNodeContextMenu,
    handleContextMenuDelete,
    handleContextMenuDuplicate,
    envCount,
    containerCount,
    resourceCount,
  };
}
