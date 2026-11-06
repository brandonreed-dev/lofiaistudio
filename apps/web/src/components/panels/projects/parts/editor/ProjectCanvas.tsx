import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  useReactFlow,
  useViewport,
  type FinalConnectionState,
} from '@xyflow/react';
import { Crosshair, Trash2 } from 'lucide-react';
import { projectNodeTypes } from '../../projectNodeCard';
import type { ProjectStatusReport } from '@lofiaistudio/shared';
import { environmentNodeId, isNodeDimmed } from '../../projectGraphHelpers';
import { useProjectEditorHotkeys } from '../../hooks/useProjectEditorHotkeys';
import type { ProjectEditorApi } from '../../hooks/useProjectEditor';
import type { EditorEnvFilter, EditorSelection } from '../../types';
import { ProjectResourcePicker, type PickerSelection } from './ProjectResourcePicker';

interface ProjectCanvasProps {
  editor: ProjectEditorApi;
  /** The editor's environment filter; dims nodes outside it. */
  environment: EditorEnvFilter;
  /** Called with the new selection; the page decides what it opens. */
  onSelectionChange: (selection: EditorSelection) => void;
  /** The live reading, so a card can draw its state chip. */
  status?: ProjectStatusReport;
  healthOpen: boolean;
  onToggleHealth: () => void;
  /** The inspector and the health popover, positioned by the page. */
  children?: ReactNode;
}

const PICKER_WIDTH = 300;
const PICKER_HEIGHT = 430;

/**
 * The canvas stage: ReactFlow plus the mock's floating bars.
 *
 * Owns everything that is only meaningful *inside* the stage — the viewport, the
 * resource picker's anchor, and the viewport-dependent hotkeys (`f` to fit needs
 * the ReactFlow instance). Graph state and the selection belong to
 * {@link useProjectEditor}. The inspector and the health popover arrive as
 * `children` so the page can position them over the stage.
 */
export function ProjectCanvas({
  editor,
  status,
  environment,
  onSelectionChange,
  healthOpen,
  onToggleHealth,
  children,
}: ProjectCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const { flowToScreenPosition, fitView, zoomIn, zoomOut } = useReactFlow();
  const { zoom } = useViewport();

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
      // Inherit the anchor's environment; otherwise join the filtered one, so a
      // node added while filtering lands where the user is looking.
      const source = connectFrom ? editor.nodes.find((node) => node.id === connectFrom) : undefined;
      const parentId =
        (source?.data.parentId as string | undefined) ??
        (environment === 'all' ? undefined : (environmentNodeId(editor.nodes, environment) ?? undefined));

      editor.addNode(selection.type, selection.label, {
        connectFrom,
        ...(parentId ? { parentId } : {}),
      });
      setPicker(null);
    },
    [editor, environment, picker],
  );

  const displayNodes = useMemo(() => {
    const withOutgoing = new Set(editor.edges.map((edge) => edge.source));
    const statusById = new Map((status?.nodes ?? []).map((row) => [row.nodeId, row]));
    return editor.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        hasOutgoing: withOutgoing.has(node.id),
        dimmed: isNodeDimmed(node, editor.nodes, environment),
        onAddFrom: handleAddFrom,
        // A **render-time** concern, not document state: the card draws a state chip from it, and
        // `flowToProjectNode` never reads it, so a status read cannot make the canvas look unsaved.
        status: statusById.get(node.id),
      },
    }));
  }, [editor.edges, editor.nodes, environment, handleAddFrom, status]);

  const displayEdges = useMemo(
    () =>
      editor.edges.map((edge) => ({
        ...edge,
        selected: editor.selection?.kind === 'edge' && editor.selection.id === edge.id,
      })),
    [editor.edges, editor.selection],
  );

  /** Dropping a connection on empty space opens the picker, connected to the source. */
  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      if (connectionState.isValid) return;
      const fromNodeId = connectionState.fromNode?.id;
      if (!fromNodeId) return;
      if ('clientX' in event) openPicker({ x: event.clientX, y: event.clientY }, fromNodeId);
    },
    [openPicker],
  );

  const openPickerFromToolbar = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    openPicker({ x: rect.left + rect.width / 2 - PICKER_WIDTH / 2, y: rect.top + 90 }, null);
  }, [openPicker]);

  useProjectEditorHotkeys({
    onAdd: openPickerFromToolbar,
    onFit: () => fitView({ padding: 0.2, duration: 200 }),
    onDelete: editor.deleteSelection,
    onSave: () => void editor.save(),
    onEscape: () => {
      setPicker(null);
      if (healthOpen) onToggleHealth();
    },
    overlayOpen: picker !== null || healthOpen,
  });

  return (
    <div
      ref={stageRef}
      className="relative min-h-0 flex-1 overflow-hidden rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)]"
    >
      <ReactFlow
        nodes={displayNodes}
        edges={displayEdges}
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
        nodeTypes={projectNodeTypes}
        fitView
        // Delete is owned by the editor so the selection state stays in step.
        deleteKeyCode={null}
        selectionKeyCode="Shift"
        multiSelectionKeyCode="Control"
        snapToGrid
        snapGrid={[12, 12]}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.3} />
        {/* No <Controls> or <MiniMap>: the mock has its own zoom readout and no
            minimap, and ReactFlow's defaults duplicated both. */}
      </ReactFlow>

      {/* Tools (top-left) */}
      <div className="absolute left-3.5 top-3.5 z-10 flex items-center gap-1 rounded-xl border border-[var(--border-c)] bg-[var(--bg-1)] p-1 shadow-[var(--shadow-md)]">
        <button
          type="button"
          onClick={openPickerFromToolbar}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#8c6cff]"
        >
          + Add resource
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
        <span className="px-1.5 text-xs text-[var(--text-3)]" data-testid="canvas-count">
          {editor.counts.nodes} nodes · {editor.counts.edges} links
        </span>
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

      {picker && (
        <ProjectResourcePicker
          anchor={{ left: picker.left, top: picker.top }}
          onPick={handlePick}
          onClose={() => setPicker(null)}
        />
      )}

      {children}
    </div>
  );
}
