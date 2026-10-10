import type { ProjectNode, ProjectNodeType } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { Node, NodeProps, NodeTypes } from '@xyflow/react';
import { Handle, Position } from '@xyflow/react';
import { Box, Database, FolderGit2, Globe, Layers, Lock, Server, Users, Workflow, Zap } from 'lucide-react';

// ─── Environment Colors ────────────────────────────────────────────────────────

export const ENV_COLORS: Record<string, string> = {
  'environment.dev': '#28a745',
  'environment.staging': '#ffc658',
  'environment.prod': '#dc3545',
};

// ─── Palette Config ────────────────────────────────────────────────────────────

interface PaletteItem {
  type: ProjectNodeType;
  label: string;
  icon: React.ReactNode;
  color: string;
  category: string;
}

export const PALETTE_ITEMS: PaletteItem[] = [
  // Environments
  {
    type: 'environment.dev',
    label: 'Dev Environment',
    icon: <Layers size={13} />,
    color: '#28a745',
    category: 'Environments',
  },
  {
    type: 'environment.staging',
    label: 'Staging Environment',
    icon: <Layers size={13} />,
    color: '#ffc658',
    category: 'Environments',
  },
  {
    type: 'environment.prod',
    label: 'Prod Environment',
    icon: <Layers size={13} />,
    color: '#dc3545',
    category: 'Environments',
  },
  // Containers
  {
    type: 'container.data',
    label: 'Data Container',
    icon: <Database size={13} />,
    color: '#6f42c1',
    category: 'Containers',
  },
  {
    type: 'container.compute',
    label: 'Compute Container',
    icon: <Box size={13} />,
    color: '#6f42c1',
    category: 'Containers',
  },
  // Resources
  { type: 'repo', label: 'Repository', icon: <FolderGit2 size={13} />, color: '#0dcaf0', category: 'Resources' },
  { type: 'database', label: 'Database', icon: <Database size={13} />, color: '#0dcaf0', category: 'Resources' },
  { type: 'vector.store', label: 'Vector Store', icon: <Layers size={13} />, color: '#0dcaf0', category: 'Resources' },
  { type: 'secrets', label: 'Secrets / Vault', icon: <Lock size={13} />, color: '#0dcaf0', category: 'Resources' },
  // Compute
  { type: 'service', label: 'Service', icon: <Server size={13} />, color: '#e83e8c', category: 'Compute' },
  { type: 'workflow.ref', label: 'Workflow Ref', icon: <Workflow size={13} />, color: '#e83e8c', category: 'Compute' },
  { type: 'agent.ref', label: 'Agent Ref', icon: <Users size={13} />, color: '#e83e8c', category: 'Compute' },
  // Network
  { type: 'endpoint', label: 'Endpoint', icon: <Globe size={13} />, color: '#20c997', category: 'Network' },
  { type: 'deployment', label: 'Deployment', icon: <Zap size={13} />, color: '#20c997', category: 'Network' },
];

export const PALETTE_CATEGORIES = ['Environments', 'Containers', 'Resources', 'Compute', 'Network'];

export function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ─── React Flow Node Component ────────────────────────────────────────────────

export function ProjectNodeComponent({ data, selected }: NodeProps) {
  const nodeType = data.nodeType as ProjectNodeType | undefined;
  const baseColor = nodeType ? (ENV_COLORS[nodeType] ?? 'var(--bg-4)') : 'var(--bg-4)';
  const isEnvironment = nodeType?.startsWith('environment') ?? false;
  const isContainer = nodeType?.startsWith('container') ?? false;

  return (
    <div
      className={`absolute cursor-move select-none text-xs ${selected ? 'shadow-[0_0_0_3px_rgba(124,92,255,0.2)]' : 'shadow-[var(--shadow-md)]'}`}
      style={{
        width: isEnvironment ? 260 : 180,
        minHeight: isEnvironment ? 120 : 40,
        background: baseColor,
        color: '#fff',
        borderRadius: isEnvironment ? 16 : isContainer ? 10 : 8,
        border: '1px solid rgba(255,255,255,0.25)',
      }}
    >
      {!isEnvironment && (
        <Handle
          type="target"
          position={Position.Left}
          className="absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-4)] -left-1.5"
        />
      )}
      <div className="px-2.5 py-2">
        <div className="text-[11px] opacity-85">{nodeType}</div>
        <div className="font-semibold">{data.label as string}</div>
      </div>
      {!isEnvironment && (
        <Handle
          type="source"
          position={Position.Right}
          className="absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full border-2 border-[var(--border-strong)] bg-[var(--bg-4)] -right-1.5"
        />
      )}
    </div>
  );
}

export const projectNodeTypes: NodeTypes = { projectNode: ProjectNodeComponent };

// ─── Flow Conversions ────────────────────────────────────────────────────────

export function projectNodeToFlow(node: ProjectNode): Node {
  return {
    id: node.id,
    type: 'projectNode',
    position: { x: node.x, y: node.y },
    data: { label: node.label, nodeType: node.type, config: node.config, parentId: node.parentId },
    style: {
      width: 180,
      background: ENV_COLORS[node.type] ?? 'var(--bg-4)',
      color: '#fff',
      border: '1px solid var(--border-strong)',
      borderRadius: node.type.startsWith('environment') ? 16 : 8,
    },
  };
}

export function flowToProjectNode(flowNode: Node): ProjectNode {
  return {
    id: flowNode.id,
    type: flowNode.data.nodeType as ProjectNode['type'],
    label: flowNode.data.label as string,
    x: Math.round(flowNode.position.x),
    y: Math.round(flowNode.position.y),
    ...defined('parentId', flowNode.data.parentId as string | undefined),
    config: (flowNode.data.config as Record<string, unknown>) ?? {},
  };
}
