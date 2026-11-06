import type { LucideIcon } from 'lucide-react';
import { Box, Database, FolderGit2, Globe, Layers, Lock, Plus, Server, Users, Workflow, Zap } from 'lucide-react';
import { Handle, Position, type NodeProps, type NodeTypes } from '@xyflow/react';
import type { ProjectNodeStatus } from '@lofiaistudio/shared';
import {
  PROJECT_NODE_ENVIRONMENT_META,
  environmentFromNodeType,
  projectNodeCategory,
  projectNodeColor,
  projectNodeTypeLabel,
  type ProjectNodeCategory,
} from './projectCatalog';

/**
 * The ReactFlow half of the project node catalogue: icons and the node card.
 *
 * Colours and labels come from `projectCatalog.ts` — this module owns only what
 * needs JSX, so there is one colour table instead of the two that used to exist
 * (the palette's `PALETTE_ITEMS` and the canvas' `ENV_COLORS`).
 */

/** Icon per node type; unknown types fall back to their category's icon. */
export const PROJECT_NODE_TYPE_ICON: Record<string, LucideIcon> = {
  'environment.dev': Layers,
  'environment.staging': Layers,
  'environment.prod': Layers,
  'container.data': Database,
  'container.compute': Box,
  repo: FolderGit2,
  database: Database,
  'vector.store': Layers,
  secrets: Lock,
  service: Server,
  'workflow.ref': Workflow,
  'agent.ref': Users,
  endpoint: Globe,
  deployment: Zap,
};

const CATEGORY_ICON: Record<ProjectNodeCategory, LucideIcon> = {
  environment: Layers,
  container: Box,
  resource: Database,
  compute: Server,
  network: Globe,
};

/** The icon for a node type, by category when the type has none of its own. */
export function projectNodeIcon(nodeType: string): LucideIcon {
  return PROJECT_NODE_TYPE_ICON[nodeType] ?? CATEGORY_ICON[projectNodeCategory(nodeType)] ?? Layers;
}

/** Per-node display data the canvas adds; none of it is part of the saved node. */
export interface ProjectNodeData extends Record<string, unknown> {
  label?: string;
  nodeType?: string;
  config?: Record<string, unknown>;
  parentId?: string;
  /** Painted from the editor's environment filter. */
  dimmed?: boolean;
  /** False once the node's output handle has no edge, which shows the `+`. */
  hasOutgoing?: boolean;
  /** Opens the resource picker anchored on this node's output handle. */
  onAddFrom?: (nodeId: string) => void;
}

/**
 * One node card: category-coloured icon, label, type line, the environment badge,
 * both handles and the mock's `+` affordance on an unconnected output.
 *
 * Environment nodes carry no handles — the graph forbids connecting them directly
 * (`useProjectEditor`'s validation), so offering a handle that always refuses the
 * drop would be a lie.
 */
export function ProjectNodeComponent({ id, data, selected }: NodeProps) {
  const nodeType = String(data.nodeType ?? '');
  const Icon = projectNodeIcon(nodeType);
  const color = projectNodeColor(nodeType);
  const environment = environmentFromNodeType(nodeType);
  const dimmed = data.dimmed === true;
  const isEnvironment = environment !== null;
  const hasOutgoing = data.hasOutgoing !== false;
  const onAddFrom = data.onAddFrom as ((nodeId: string) => void) | undefined;
  const status = data.status as ProjectNodeStatus | undefined;

  /**
   * The card's state chip.
   *
   * A dot only where a dot means something: `declared` is drawn as a **hollow** ring, because a filled dot
   * would read as "checked and fine" for a node nothing on this machine measures — the one lie a canvas of
   * green dots tells. The title carries the measured sentence, so the chip is checkable rather than
   * decorative.
   */
  const chip = status
    ? {
        declared: {
          className: 'border border-dashed border-[var(--text-3)] bg-transparent',
          label: `Declared — ${status.detail}`,
        },
        ok: {
          className: 'border border-[var(--green)] bg-[var(--green)]',
          label: `Live — ${status.detail}`,
        },
        attention: {
          className: 'border border-[var(--amber)] bg-[var(--amber)]',
          label: `Needs attention — ${status.detail}`,
        },
      }[status.measured ? (status.state === 'declared' ? 'declared' : status.state) : 'declared']
    : null;

  return (
    <div
      data-testid={`project-node-${id}`}
      className={`relative flex h-[58px] w-[190px] cursor-move select-none items-center gap-2.5 rounded-xl border-[1.5px] bg-[var(--bg-2)] px-3 shadow-[var(--shadow-md)] transition-colors ${
        selected ? 'border-[var(--accent)] shadow-[0_0_0_3px_rgba(124,92,255,0.2)]' : 'border-[var(--border-strong)]'
      } ${dimmed ? 'opacity-30' : ''}`}
    >
      {environment && (
        <span
          className="absolute -top-2 left-3 rounded-full px-1.5 py-px text-[9.5px] font-extrabold uppercase tracking-[0.05em] text-white"
          style={{ background: PROJECT_NODE_ENVIRONMENT_META[environment].color }}
        >
          {environment}
        </span>
      )}

      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-white" style={{ background: color }}>
        <Icon size={15} />
      </span>
      <span className="min-w-0">
        <b className="block truncate text-[13px] font-semibold text-[var(--text-0)]">{String(data.label ?? '')}</b>
        <small className="block truncate font-mono text-[10.5px] text-[var(--text-3)]">
          {projectNodeTypeLabel(nodeType)}
        </small>
      </span>

      {chip && (
        <span
          data-testid={`project-node-status-${id}`}
          title={chip.label}
          aria-label={chip.label}
          className={`absolute right-2 top-2 h-2 w-2 rounded-full ${chip.className}`}
        />
      )}

      {!isEnvironment && (
        <Handle
          type="target"
          position={Position.Left}
          className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-2)]"
        />
      )}
      {!isEnvironment && (
        <Handle
          type="source"
          position={Position.Right}
          className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-2)]"
        />
      )}

      {!isEnvironment && !hasOutgoing && onAddFrom && (
        <button
          type="button"
          title="Add a resource connected to this output"
          aria-label={`Add a resource after ${String(data.label ?? 'this node')}`}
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

export const projectNodeTypes: NodeTypes = {
  projectNode: ProjectNodeComponent,
};
