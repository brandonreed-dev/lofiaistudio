import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  useReactFlow,
  useViewport,
  type FinalConnectionState,
} from '@xyflow/react';
import { Crosshair, Plus, Trash2 } from 'lucide-react';
import { useCollection } from '@/lib/queries/collections';
import { nodeTypes } from '../../nodeCard';
import { useWorkflowHotkeys } from '../../hooks/useWorkflowHotkeys';
import type { WorkflowEditorApi } from '../../hooks/useWorkflowEditor';
import type { EditorSelection } from '../../types';
import { ExecutionLog } from './ExecutionLog';
import { NodePicker, type PickerSelection } from './NodePicker';

interface WorkflowCanvasProps {
  editor: WorkflowEditorApi;
  /** Called with the new selection; the tab decides what it opens. */
  onSelectionChange: (selection: EditorSelection) => void;
  logsOpen: boolean;
  onToggleLogs: () => void;
  /** The inspector overlay, positioned by the tab. */
  children?: ReactNode;
}

const PICKER_WIDTH = 300;
const PICKER_HEIGHT = 440;

/**
 * The canvas stage: ReactFlow plus the mock's three floating bars.
 *
 * Owns everything that is only meaningful *inside* the stage — the viewport, the
 * node picker's anchor, and the viewport-dependent hotkeys (`f` to fit needs the
 * ReactFlow instance). Graph state and the selection belong to
 * {@link useWorkflowEditor}. The inspector arrives as `children` so the tab can
 * position it over the stage; the execution log is drawn here because it belongs
 * to the canvas's exec bar.
 */
export function WorkflowCanvas({ editor, onSelectionChange, logsOpen, onToggleLogs, children }: WorkflowCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const { flowToScreenPosition, fitView, zoomIn, zoomOut } = useReactFlow();
  const { zoom } = useViewport();
  const { data: skills = [] } = useCollection('skills');
  const { data: agents = [] } = useCollection('agents');

  const [picker, setPicker] = useState<{ left: number; top: number; connectFrom: string | null } | null>(null);

  /** Open the picker at a client point, clamped inside the stage. */
  const openPicker = useCallback((client: { x: number; y: number }, connectFrom: string | null) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPicker({
      left: Math.max(10, Math.min(rect.width - PICKER_WIDTH - 10, client.x - rect.left)),
      top: Math.max(10, Math.min(Math.max(10, rect.height - PICKER_HEIGHT - 10), client.y - rect.top)),
      connectFrom,
    });
  }, []);

  /** The node card's `+`: anchor the picker on that node's output handle. */
  const handleAddFrom = useCallback(
    (nodeId: string) => {
      const node = editor.nodes.find((candidate) => candidate.id === nodeId);
      const anchor = node ? flowToScreenPosition({ x: node.position.x + 220, y: node.position.y }) : { x: 0, y: 0 };
      openPicker(anchor, nodeId);
    },
    [editor.nodes, flowToScreenPosition, openPicker],
  );

  const handlePick = useCallback(
    (selection: PickerSelection) => {
      const connectFrom = picker?.connectFrom ?? null;
      editor.addNode(selection.type, selection.label, { config: selection.config, connectFrom });
      setPicker(null);
    },
    [editor, picker],
  );

  const displayNodes = useMemo(() => {
    const withOutgoing = new Set(editor.edges.map((edge) => edge.source));
    return editor.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        status: editor.nodeStatuses.get(node.id) ?? 'idle',
        hasOutgoing: withOutgoing.has(node.id),
        onAddFrom: handleAddFrom,
      },
    }));
  }, [editor.edges, editor.nodeStatuses, editor.nodes, handleAddFrom]);

  /** Dropping a connection on empty space opens the picker, connected to the source. */
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      if (connectionState.isValid) return;
      const fromNodeId = connectionState.fromNode?.id;
      if (!fromNodeId) return;
      const point = 'clientX' in event ? { x: event.clientX, y: event.clientY } : null;
      if (point) openPicker(point, fromNodeId);
    },
    [openPicker],
  );

  const openPickerFromToolbar = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    openPicker({ x: rect.left + rect.width / 2 - PICKER_WIDTH / 2, y: rect.top + 90 }, null);
  }, [openPicker]);

  useWorkflowHotkeys({
    onAdd: openPickerFromToolbar,
    onFit: () => fitView({ padding: 0.2, duration: 200 }),
    onDelete: editor.deleteSelection,
    onRun: () => void editor.run(),
    onSave: () => void editor.save(),
    onEscape: () => setPicker(null),
    overlayOpen: picker !== null,
  });

  return (
    <div
      ref={stageRef}
      className="relative min-h-0 flex-1 overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
    >
      <ReactFlow
        nodes={displayNodes}
        edges={editor.edges}
        onNodesChange={editor.onNodesChange}
        onEdgesChange={editor.onEdgesChange}
        onConnect={editor.onConnect}
        onConnectEnd={handleConnectEnd}
        onNodeClick={(_, node) => onSelectionChange({ kind: 'node', id: node.id })}
        onEdgeClick={(_, edge) => onSelectionChange({ kind: 'edge', id: edge.id })}
        onPaneClick={() => {
          setPicker(null);
          onSelectionChange(null);
        }}
        nodeTypes={nodeTypes}
        fitView
        // Delete is owned by the editor so the selection state stays in step.
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode="Control"
        snapToGrid
        snapGrid={[12, 12]}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.3} />
        {/* No <Controls> or <MiniMap>: the mock has its own zoom readout below and
            no minimap, and ReactFlow's defaults duplicated both. */}
      </ReactFlow>

      {/* Tools (top-left) */}
      <div className="absolute left-3.5 top-3.5 z-10 flex gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-md)]">
        <button
          type="button"
          onClick={openPickerFromToolbar}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
        >
          <Plus size={12} />
          Add node
        </button>
        <button
          type="button"
          title="Fit (f)"
          aria-label="Fit the graph in view"
          onClick={() => fitView({ padding: 0.2, duration: 200 })}
          className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          <Crosshair size={13} />
        </button>
        <button
          type="button"
          title="Delete selection"
          aria-label="Delete selection"
          disabled={!editor.selection}
          onClick={editor.deleteSelection}
          className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 size={13} />
        </button>
      </div>

      {/* Zoom (bottom-left) */}
      <div className="absolute bottom-3.5 left-3.5 z-10 flex items-center gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-md)]">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => zoomOut({ duration: 150 })}
          className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          −
        </button>
        <span className="w-[42px] text-center text-xs text-[var(--text-3)]" data-testid="zoom-readout">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => zoomIn({ duration: 150 })}
          className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          ＋
        </button>
      </div>

      {/* Execution (bottom-centre) */}
      <div className="absolute bottom-3.5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-md)]">
        <button
          type="button"
          onClick={() => void editor.run()}
          disabled={editor.running}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-5 text-[13px] font-bold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {editor.running ? 'Running…' : '▶ Execute workflow'}
        </button>
        <button
          type="button"
          aria-pressed={logsOpen}
          onClick={onToggleLogs}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors"
        >
          Logs
        </button>
      </div>

      <ExecutionLog open={logsOpen} lines={editor.logLines} run={editor.activeRun} onClose={onToggleLogs} />

      {picker && (
        <NodePicker
          anchor={{ left: picker.left, top: picker.top }}
          skills={skills}
          agents={agents}
          onPick={handlePick}
          onClose={() => setPicker(null)}
        />
      )}

      {children}
    </div>
  );
}
