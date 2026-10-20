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

export function createFluxImageWorkflow(): Partial<WorkflowType> {
  const triggerId = generateId();
  const imageId = generateId();
  const outputId = generateId();
  return {
    name: 'Flux Image Creation',
    description: 'Generate Flux-style images with editable prompt and image parameters.',
    project: 'Image',
    category: 'Image',
    enabled: true,
    nodes: [
      { id: triggerId, type: 'trigger.manual', label: 'Manual trigger', x: 80, y: 120, config: {} },
      {
        id: imageId,
        type: 'model.image',
        label: 'Flux image',
        x: 360,
        y: 120,
        config: {
          prompt: 'A cinematic Flux image, crisp detail, natural lighting',
          negativePrompt: '',
          width: 512,
          height: 512,
          steps: 20,
          cfgScale: 7.5,
          sampler: 'euler',
          scheduler: 'normal',
        },
      },
      {
        id: outputId,
        type: 'output.note',
        label: 'Image result',
        x: 640,
        y: 120,
        config: { note: 'Flux image generation completed.' },
      },
    ],
    edges: [
      { id: generateId(), from: triggerId, to: imageId },
      { id: generateId(), from: imageId, to: outputId },
    ],
  };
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
  }));
  return { ...workflow, nodes, edges };
}
