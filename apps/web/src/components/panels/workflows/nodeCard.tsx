import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  BookOpen,
  Bot,
  Clock,
  Code2,
  Cpu,
  Database,
  GitBranch,
  GitMerge,
  Globe,
  Image as ImageIcon,
  Layers,
  Mail,
  Mic2,
  Play,
  Plus,
  Repeat,
  Save,
  Volume2,
} from 'lucide-react';
import { Handle, Position, type NodeProps, type NodeTypes } from '@xyflow/react';
import { nodeCategory, nodeColor, nodeTypeLabel } from './nodeCatalog';
import type { NodeRunStatus } from './types';

/**
 * The ReactFlow half of the node catalogue: icons and the node card.
 *
 * Colours and labels come from `nodeCatalog.ts` — this module owns only what
 * needs JSX, so there is one colour table instead of the three that used to
 * exist (the palette, the canvas head gradient and the inspector badge).
 */

/** Icon per node type; unknown types fall back to their category's icon. */
export const NODE_TYPE_ICON: Record<string, LucideIcon> = {
  'trigger.manual': Play,
  'trigger.schedule': Clock,
  'model.text': Cpu,
  'model.image': ImageIcon,
  'model.video': Play,
  'model.audio.tts': Volume2,
  'model.audio.stt': Mic2,
  skill: Layers,
  'logic.branch': GitBranch,
  'logic.loop': Repeat,
  'logic.transform': Code2,
  'logic.merge': GitMerge,
  'output.note': BookOpen,
  'output.toast': Bell,
  'output.file': Save,
  'output.database': Database,
  'output.email': Mail,
  'utility.comment': BookOpen,
  'utility.subworkflow': Layers,
  'utility.http': Globe,
  'agent.ref': Bot,
};

const CATEGORY_ICON: Record<string, LucideIcon> = {
  trigger: Play,
  model: Cpu,
  skill: Layers,
  logic: GitBranch,
  output: Bell,
  utility: Globe,
  agent: Bot,
};

/** The icon for a node type, by category when the type has none of its own. */
export function nodeIcon(nodeType: string): LucideIcon {
  return NODE_TYPE_ICON[nodeType] ?? CATEGORY_ICON[nodeCategory(nodeType)] ?? Layers;
}

/** Per-node display data the canvas adds; none of it is part of the saved node. */
export interface WorkflowNodeData extends Record<string, unknown> {
  label?: string;
  nodeType?: string;
  config?: Record<string, unknown>;
  /** Painted from the last run — see `nodeStatusesFromRun`. */
  status?: NodeRunStatus;
  /** False once the node's output handle has no edge, which shows the `+`. */
  hasOutgoing?: boolean;
  /** Opens the picker anchored on this node's output handle. */
  onAddFrom?: (nodeId: string) => void;
}

const STATUS_BADGE: Record<NodeRunStatus, { className: string; text: string } | null> = {
  idle: null,
  running: {
    className: 'border-2 border-[var(--accent)] border-t-transparent animate-spin bg-transparent',
    text: '',
  },
  ok: { className: 'bg-[var(--green)] text-white', text: '✓' },
  skipped: { className: 'bg-[var(--amber)] text-white', text: '!' },
  error: { className: 'bg-[var(--red)] text-white', text: '✕' },
};

/**
 * One node card: category-coloured icon, label, type line, the last run's
 * status, both handles, and the mock's `+` affordance on an unconnected output.
 */
export function WorkflowNodeComponent({ id, data, selected }: NodeProps) {
  const nodeType = String(data.nodeType ?? '');
  const Icon = nodeIcon(nodeType);
  const color = nodeColor(nodeType);
  const status = (data.status as NodeRunStatus | undefined) ?? 'idle';
  const badge = STATUS_BADGE[status];
  const isTrigger = nodeType.startsWith('trigger.');
  const onAddFrom = data.onAddFrom as ((nodeId: string) => void) | undefined;
  const hasOutgoing = data.hasOutgoing !== false;

  return (
    <div
      className={`relative flex h-[60px] w-[200px] cursor-move select-none items-center gap-2.5 rounded-xl border-[1.5px] bg-[var(--bg-2)] px-3 shadow-[var(--shadow-md)] transition-colors ${
        selected ? 'border-[var(--accent)] shadow-[0_0_0_3px_rgba(124,92,255,0.2)]' : 'border-[var(--border-strong)]'
      } ${status === 'skipped' ? 'opacity-45' : ''} ${status === 'running' ? 'border-[var(--accent)]' : ''}`}
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white" style={{ background: color }}>
        <Icon size={15} />
      </span>
      <span className="min-w-0">
        <b className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{String(data.label ?? '')}</b>
        <small className="block truncate font-mono text-[10.5px] text-[var(--text-3)]">{nodeTypeLabel(nodeType)}</small>
      </span>

      {badge && (
        <span
          aria-hidden
          data-testid={`node-status-${id}`}
          className={`absolute -right-2 -top-2 grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold ${badge.className}`}
        >
          {badge.text}
        </span>
      )}

      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Left}
          className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-2)]"
        />
      )}
      <Handle
        type="source"
        position={Position.Right}
        className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-2)]"
      />

      {!hasOutgoing && onAddFrom && (
        <button
          type="button"
          title="Add a node connected to this output"
          aria-label={`Add a node after ${String(data.label ?? 'this node')}`}
          // `nodrag` is ReactFlow's own opt-out: its drag starts from a native
          // pointerdown listener on the node wrapper, which a React
          // `stopPropagation` (delegated at the root) cannot intercept.
          className="nodrag absolute -right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 cursor-pointer place-items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-2)] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          onClick={(event) => {
            event.stopPropagation();
            onAddFrom(id);
          }}
        >
          <Plus size={11} />
        </button>
      )}
    </div>
  );
}

export const nodeTypes: NodeTypes = {
  workflowNode: WorkflowNodeComponent,
};
