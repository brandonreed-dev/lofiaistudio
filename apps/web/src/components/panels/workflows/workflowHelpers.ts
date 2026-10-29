import type { Workflow as WorkflowType, WorkflowNode, WorkflowEdge } from '@lofiaistudio/shared';
import type { Node, Edge } from '@xyflow/react';

/**
 * Pure helpers & mappings for the workflows panel.
 * Kept free of JSX / state so the module is trivially testable and reusable.
 *
 * The JSON-format rules (`detectFormat`, `isOrchestrationWorkflow`, the ComfyUI skill
 * naming) now live in `@lofiaistudio/shared`, because the Code panel's "Import to
 * Workflows" action needs the same answers and a `lib/services` module must not import
 * a panel. They are re-exported here so existing call sites are unchanged.
 */

export {
  DEFAULT_WORKFLOW_CATEGORY,
  EXT_FORMAT_LABEL,
  comfySkillId,
  comfySkillName,
  detectFormat,
  extractComfyClassTypes,
  isOrchestrationWorkflow,
  workflowCategory,
} from '@lofiaistudio/shared';
export type { ExternalFormat } from '@lofiaistudio/shared';

export function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function generateToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 32; i++) result += chars.charAt(Math.floor(Math.random() * chars.length));
  return result;
}

/** Native Workflow → React Flow nodes/edges. */
export function workflowToFlow(workflow: WorkflowType): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = workflow.nodes.map((n) => ({
    id: n.id,
    type: 'workflowNode',
    position: { x: n.x, y: n.y },
    data: { label: n.label, nodeType: n.type, config: n.config },
  }));
  const edges: Edge[] = workflow.edges.map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: 'smoothstep',
    animated: false,
    style: { stroke: 'var(--accent)', strokeWidth: 2, opacity: 0.6 },
    // An arm label is graph data, not decoration: the runner routes a `logic.branch` by it, so it has
    // to survive the round-trip and be visible on the canvas.
    ...(e.label
      ? {
          label: e.label,
          labelStyle: { fill: 'var(--text-1)', fontSize: 11 },
          labelBgStyle: { fill: 'var(--bg-1)' },
        }
      : {}),
  }));
  return { nodes, edges };
}

/** React Flow nodes/edges → native Workflow. */
export function flowToWorkflow(workflow: WorkflowType, flowNodes: Node[], flowEdges: Edge[]): WorkflowType {
  const nodes: WorkflowNode[] = flowNodes.map((n) => ({
    id: n.id,
    type: n.data.nodeType as string as WorkflowNode['type'],
    label: n.data.label as string,
    x: Math.round(n.position.x),
    y: Math.round(n.position.y),
    config: (n.data.config as Record<string, unknown>) ?? {},
  }));
  const edges: WorkflowEdge[] = flowEdges.map((e) => ({
    id: e.id,
    from: e.source,
    to: e.target,
    ...(typeof e.label === 'string' && e.label ? { label: e.label } : {}),
  }));
  return { ...workflow, nodes, edges };
}
