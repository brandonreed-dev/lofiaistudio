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
import type { Workflow as WorkflowType, WorkflowRun } from '@lofiaistudio/shared';
import { runWorkflow } from '@/lib/queries/collections';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import { generateId, flowToWorkflow, workflowToFlow } from '../workflowHelpers';
import { executionLogFromRun, isFlowDirty, nodeStatusesFromRun } from '../workflowEditorHelpers';
import { nodeTypeLabel } from '../nodeCatalog';
import type { EditorSelection, NodeRunStatus } from '../types';

/** Where a newly added node sits when the caller has no anchor. */
const CASCADE_ORIGIN: XYPosition = { x: 80, y: 80 };
const CASCADE_STEP = 220;

export interface WorkflowEditorApi {
  nodes: Node[];
  edges: Edge[];
  /** ReactFlow's change handlers. */
  onNodesChange: ReturnType<typeof useNodesState<Node>>[2];
  onEdgesChange: ReturnType<typeof useEdgesState<Edge>>[2];
  /** The raw setters, for the config editors that rewrite a whole node. */
  setNodes: Dispatch<SetStateAction<Node[]>>;
  setEdges: Dispatch<SetStateAction<Edge[]>>;
  onConnect: OnConnect;

  selection: EditorSelection;
  selectedNode: Node | null;
  selectedEdge: Edge | null;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  clearSelection: () => void;
  /** Writes an arm label (`'true'` / `'false'`) onto an edge; `null` clears it. */
  setEdgeLabel: (id: string, label: string | null) => void;

  addNode: (
    type: string,
    label: string,
    options?: { config?: Record<string, unknown>; position?: XYPosition; connectFrom?: string | null },
  ) => string;
  deleteSelection: () => void;
  renameNode: (id: string, label: string) => void;
  updateNodeConfig: (id: string, key: string, value: unknown) => void;
  removeNodeConfigKey: (id: string, key: string) => void;

  dirty: boolean;
  saving: boolean;
  running: boolean;
  save: () => Promise<void>;
  run: () => Promise<void>;

  /** The run the canvas and the inspector describe, or `null` if there is none. */
  activeRun: WorkflowRun | null;
  nodeStatuses: Map<string, NodeRunStatus>;
  logLines: string[];
}

/**
 * The editor's state machine: the canvas graph, the selection, dirty tracking,
 * save and run.
 *
 * A hook rather than a store slice because nodes and edges are ReactFlow-owned
 * imperative state that only the editor consumes — the same reasoning as
 * `useAudioRecorder`. The panel root keeps the cross-component state (`tab`,
 * `selectedWorkflowId`); the canvas, the inspector and the log drawer all read
 * this one object, so nothing is prop-drilled twice.
 */
export function useWorkflowEditor({
  workflow,
  latestRun,
  onSave,
}: {
  workflow: WorkflowType;
  /** The newest run for this workflow, from the runs query. */
  latestRun: WorkflowRun | null;
  onSave: (workflow: WorkflowType, nodes: Node[], edges: Edge[]) => Promise<void>;
}): WorkflowEditorApi {
  const pushToast = useOrchestrationStore((state) => state.pushToast);

  const initial = useMemo(() => workflowToFlow(workflow), [workflow]);
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [selection, setSelection] = useState<EditorSelection>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  /** The run this editor just triggered, so statuses paint before the query refetches. */
  const [freshRun, setFreshRun] = useState<WorkflowRun | null>(null);

  // Opening a different workflow replaces the canvas. Keyed on the id, not the
  // object, so a background refetch cannot discard in-progress edits.
  useEffect(() => {
    const { nodes: nextNodes, edges: nextEdges } = workflowToFlow(workflow);
    setNodes(nextNodes);
    setEdges(nextEdges);
    setSelection(null);
    setFreshRun(null);
    // Keyed on the id, not the object: a background refetch hands back a new
    // workflow object and must not discard in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- workflowToFlow reads the graph, which only changes when the id does.
  }, [workflow.id, setNodes, setEdges]);

  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      setEdges((current) =>
        addEdge(
          {
            ...params,
            id: generateId(),
            type: 'smoothstep',
            animated: false,
            style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
          },
          current,
        ),
      );
    },
    [setEdges],
  );

  const selectedNode = useMemo(
    () => (selection?.kind === 'node' ? (nodes.find((node) => node.id === selection.id) ?? null) : null),
    [nodes, selection],
  );

  const selectedEdge = useMemo(
    () => (selection?.kind === 'edge' ? (edges.find((edge) => edge.id === selection.id) ?? null) : null),
    [edges, selection],
  );

  /**
   * Set (or clear) an edge's arm label.
   *
   * Small enough to look like it belongs in the canvas, but it is here because it changes what the
   * graph *means*: the runner routes a `logic.branch` by this label, so writing it has to go through
   * the same dirty-tracking path as any other edit.
   */
  const setEdgeLabel = useCallback(
    (id: string, label: string | null) => {
      setEdges((current) =>
        current.map((edge) => {
          if (edge.id !== id) return edge;
          // `delete` rather than assigning `undefined`: ReactFlow's edge type does not accept an
          // explicit `label: undefined`, and an absent label is what keeps `isFlowDirty` honest.
          const next: Edge = { ...edge };
          if (label) {
            next.label = label;
            next.labelStyle = { fill: 'var(--text-1)', fontSize: 11 };
            next.labelBgStyle = { fill: 'var(--bg-1)' };
          } else {
            delete next.label;
            delete next.labelStyle;
            delete next.labelBgStyle;
          }
          return next;
        }),
      );
    },
    [setEdges],
  );

  const selectNode = useCallback((id: string | null) => {
    setSelection(id ? { kind: 'node', id } : null);
  }, []);

  const selectEdge = useCallback((id: string | null) => {
    setSelection(id ? { kind: 'edge', id } : null);
  }, []);

  const addNode = useCallback<WorkflowEditorApi['addNode']>(
    (type, label, options = {}) => {
      const id = generateId();
      setNodes((current) => {
        const anchorNode = options.connectFrom
          ? current.find((node) => node.id === options.connectFrom)
          : (selectedNode ?? current[current.length - 1] ?? null);
        const position =
          options.position ??
          (anchorNode
            ? { x: anchorNode.position.x + CASCADE_STEP, y: anchorNode.position.y }
            : { x: CASCADE_ORIGIN.x + current.length * 40, y: CASCADE_ORIGIN.y + current.length * 40 });
        return current.concat({
          id,
          type: 'workflowNode',
          position,
          data: { label, nodeType: type, config: options.config ?? {} },
        });
      });

      // A trigger cannot have an inbound edge, so adding one from a handle does
      // not connect — the picker's own guard, mirroring the mock.
      if (options.connectFrom && !type.startsWith('trigger.')) {
        const source = options.connectFrom;
        setEdges((current) =>
          current.concat({
            id: generateId(),
            source,
            target: id,
            type: 'smoothstep',
            animated: false,
            style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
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

  const clearSelection = useCallback(() => setSelection(null), []);

  const dirty = useMemo(() => isFlowDirty(workflow, nodes, edges), [workflow, nodes, edges]);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      await onSave(workflow, nodes, edges);
    } finally {
      setSaving(false);
    }
  }, [edges, nodes, onSave, workflow]);

  const run = useCallback(async () => {
    setRunning(true);
    try {
      // The server executes the *stored* graph, so an unsaved canvas would run
      // something else. Save first — the same reason the mock saves on Execute.
      await onSave(workflow, nodes, edges);
      setFreshRun(await runWorkflow(workflow.id));
    } catch {
      pushToast('Failed to run workflow');
    } finally {
      setRunning(false);
    }
  }, [edges, nodes, onSave, pushToast, workflow]);

  const activeRun = freshRun ?? latestRun;

  const nodeStatuses = useMemo(
    () =>
      activeRun
        ? nodeStatusesFromRun(
            activeRun,
            nodes.map((node) => node.id),
          )
        : new Map<string, NodeRunStatus>(),
    [activeRun, nodes],
  );

  const logLines = useMemo(
    () =>
      activeRun
        ? executionLogFromRun(
            activeRun,
            nodes.map((node) => ({
              id: node.id,
              label: String(node.data?.label ?? nodeTypeLabel(String(node.data?.nodeType ?? ''))),
              type: String(node.data?.nodeType ?? ''),
            })),
          )
        : [],
    [activeRun, nodes],
  );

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
    selectedEdge,
    selectNode,
    selectEdge,
    clearSelection,
    setEdgeLabel,
    addNode,
    deleteSelection,
    renameNode,
    updateNodeConfig,
    removeNodeConfigKey,
    dirty,
    saving,
    running,
    save,
    run,
    activeRun,
    nodeStatuses,
    logLines,
  };
}

/** The saved shape of the canvas — used by Save and by a version snapshot. */
export function editorSnapshot(workflow: WorkflowType, nodes: Node[], edges: Edge[]): WorkflowType {
  return flowToWorkflow(workflow, nodes, edges);
}
