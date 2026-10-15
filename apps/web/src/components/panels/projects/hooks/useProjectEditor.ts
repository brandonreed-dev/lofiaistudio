import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type OnConnect,
  type XYPosition,
} from '@xyflow/react';
import type { Project } from '@lofiaistudio/shared';
import { triggerDownload } from '@/components/ui/dialog';
import { projectNodeToFlow, generateId } from '../projectGraphHelpers';
import { isFlowDirty, projectExportPayload } from '../projectEditorHelpers';
import type { EditorSelection } from '../types';

/** Where a newly added node sits when the caller has no anchor. */
const CASCADE_ORIGIN: XYPosition = { x: 80, y: 80 };
const CASCADE_STEP = 260;

/** The edge styling every connection shares. */
const EDGE_STYLE = { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 } as const;

export interface ProjectEditorApi {
  nodes: Node[];
  edges: Edge[];
  onNodesChange: ReturnType<typeof useNodesState<Node>>[2];
  onEdgesChange: ReturnType<typeof useEdgesState<Edge>>[2];
  /** The raw setters, for the config editors that rewrite a whole node. */
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onConnect: OnConnect;

  selection: EditorSelection;
  selectedNode: Node | null;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  clearSelection: () => void;

  addNode: (
    type: string,
    label: string,
    options?: {
      config?: Record<string, unknown>;
      position?: XYPosition;
      connectFrom?: string | null;
      parentId?: string;
    },
  ) => string;
  deleteSelection: () => void;
  renameNode: (id: string, label: string) => void;
  updateNodeConfig: (id: string, key: string, value: unknown) => void;
  removeNodeConfigKey: (id: string, key: string) => void;
  /** Reparent a node into (or out of) an environment. */
  setNodeParent: (id: string, parentId: string | undefined) => void;

  dirty: boolean;
  saving: boolean;
  save: () => Promise<void>;
  exportJson: () => void;
  counts: { nodes: number; edges: number };
}

/**
 * The project editor's state machine: the canvas graph, the selection, dirty
 * tracking, save and export.
 *
 * A hook rather than a store slice because nodes and edges are ReactFlow-owned
 * imperative state that only the editor consumes — the same reasoning as
 * `useWorkflowEditor` / `useAudioRecorder`. The page keeps only what the toolbar
 * and the canvas must agree on (the environment filter); the canvas, the inspector
 * and the picker all read this one object, so nothing is prop-drilled twice.
 */
export function useProjectEditor({
  project,
  onSave,
}: {
  project: Project;
  onSave: (project: Project, nodes: Node[], edges: Edge[]) => Promise<void>;
}): ProjectEditorApi {
  const initial = useMemo(
    () => ({
      nodes: (project.nodes ?? []).map(projectNodeToFlow),
      edges: (project.edges ?? []).map(
        (edge) => ({ id: edge.id, source: edge.from, target: edge.to, type: 'smoothstep' }) as Edge,
      ),
    }),
    [project],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [selection, setSelection] = useState<EditorSelection>(null);
  const [saving, setSaving] = useState(false);

  // Re-seed the canvas when a different project is opened. Keyed on the id, not
  // the object: a background refetch hands back a new project object and must not
  // discard in-progress edits.
  useEffect(() => {
    setNodes(initial.nodes);
    setEdges(initial.edges);
    setSelection(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `initial` is derived from the project graph, which only changes when the id does.
  }, [project.id, setNodes, setEdges]);

  const validateConnection = useCallback(
    (connection: Connection): string | null => {
      const sourceId = connection.source;
      const targetId = connection.target;
      if (!sourceId || !targetId) return 'Invalid connection';

      const src = nodes.find((node) => node.id === sourceId);
      const tgt = nodes.find((node) => node.id === targetId);
      if (!src || !tgt) return 'Node not found';

      const sourceType = src.data.nodeType as string | undefined;
      const targetType = tgt.data.nodeType as string | undefined;

      const sourceEnv = sourceType?.startsWith('environment')
        ? sourceType
        : src.data.parentId
          ? (nodes.find((node) => node.id === src.data.parentId)?.data.nodeType as string | undefined)
          : undefined;
      const targetEnv = targetType?.startsWith('environment')
        ? targetType
        : tgt.data.parentId
          ? (nodes.find((node) => node.id === tgt.data.parentId)?.data.nodeType as string | undefined)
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

  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      if (validateConnection(params)) return;
      setEdges((current) =>
        addEdge({ ...params, id: generateId(), type: 'smoothstep', animated: false, style: EDGE_STYLE }, current),
      );
    },
    [setEdges, validateConnection],
  );

  const selectedNode = useMemo(
    () => (selection?.kind === 'node' ? (nodes.find((node) => node.id === selection.id) ?? null) : null),
    [nodes, selection],
  );

  const selectNode = useCallback((id: string | null) => setSelection(id ? { kind: 'node', id } : null), []);
  const selectEdge = useCallback((id: string | null) => setSelection(id ? { kind: 'edge', id } : null), []);
  const clearSelection = useCallback(() => setSelection(null), []);

  const addNode = useCallback<ProjectEditorApi['addNode']>(
    (type, label, options = {}) => {
      const id = generateId();
      setNodes((current) => {
        const anchor = options.connectFrom
          ? current.find((node) => node.id === options.connectFrom)
          : (selectedNode ?? current[current.length - 1] ?? null);
        const position =
          options.position ??
          (anchor
            ? { x: anchor.position.x + CASCADE_STEP, y: anchor.position.y }
            : { x: CASCADE_ORIGIN.x + current.length * 40, y: CASCADE_ORIGIN.y + current.length * 40 });

        // Inherit the anchor's environment unless the caller named one, so a node
        // added from inside an environment joins it rather than the project root.
        const parentId = options.parentId ?? (anchor?.data.parentId as string | undefined);

        return current.concat({
          id,
          type: 'projectNode',
          position,
          data: { label, nodeType: type, ...(parentId ? { parentId } : {}), config: options.config ?? {} },
        });
      });

      // Environment nodes carry no handles, so adding one from a handle does not
      // connect — the picker's own guard, mirroring the mock.
      if (options.connectFrom && !type.startsWith('environment.')) {
        const source = options.connectFrom;
        setEdges((current) =>
          current.concat({
            id: generateId(),
            source,
            target: id,
            type: 'smoothstep',
            animated: false,
            style: EDGE_STYLE,
          }),
        );
      }

      setSelection({ kind: 'node', id });
      return id;
    },
    [selectedNode, setEdges, setNodes],
  );

  const deleteSelection = useCallback(() => {
    setSelection((current) => {
      if (!current) return current;
      if (current.kind === 'edge') {
        setEdges((existing) => existing.filter((edge) => edge.id !== current.id));
      } else {
        setNodes((existing) => existing.filter((node) => node.id !== current.id));
        setEdges((existing) => existing.filter((edge) => edge.source !== current.id && edge.target !== current.id));
      }
      return null;
    });
  }, [setEdges, setNodes]);

  const renameNode = useCallback(
    (id: string, label: string) => {
      setNodes((current) =>
        current.map((node) => (node.id === id ? { ...node, data: { ...node.data, label } } : node)),
      );
    },
    [setNodes],
  );

  const updateNodeConfig = useCallback(
    (id: string, key: string, value: unknown) => {
      setNodes((current) =>
        current.map((node) =>
          node.id === id
            ? {
                ...node,
                data: {
                  ...node.data,
                  config: { ...((node.data.config as Record<string, unknown>) ?? {}), [key]: value },
                },
              }
            : node,
        ),
      );
    },
    [setNodes],
  );

  const removeNodeConfigKey = useCallback(
    (id: string, key: string) => {
      setNodes((current) =>
        current.map((node) => {
          if (node.id !== id) return node;
          const config = { ...((node.data.config as Record<string, unknown>) ?? {}) };
          delete config[key];
          return { ...node, data: { ...node.data, config } };
        }),
      );
    },
    [setNodes],
  );

  const setNodeParent = useCallback(
    (id: string, parentId: string | undefined) => {
      setNodes((current) =>
        current.map((node) => {
          if (node.id !== id) return node;
          const data = { ...node.data };
          if (parentId) data.parentId = parentId;
          else delete data.parentId;
          return { ...node, data };
        }),
      );
    },
    [setNodes],
  );

  const dirty = useMemo(() => isFlowDirty(project, nodes, edges), [project, nodes, edges]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await onSave(project, nodes, edges);
    } finally {
      setSaving(false);
    }
  }, [edges, nodes, onSave, project]);

  const exportJson = useCallback(() => {
    triggerDownload(`${project.name}.json`, projectExportPayload(project, nodes, edges));
  }, [edges, nodes, project]);

  return {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    setNodes,
    setEdges,
    onConnect,
    selection,
    selectedNode,
    selectNode,
    selectEdge,
    clearSelection,
    addNode,
    deleteSelection,
    renameNode,
    updateNodeConfig,
    removeNodeConfigKey,
    setNodeParent,
    dirty,
    saving,
    save,
    exportJson,
    counts: { nodes: nodes.length, edges: edges.length },
  };
}
