import type { Project, ProjectNode } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import type { Node } from '@xyflow/react';
import { environmentFromNodeType, type ProjectNodeEnvironment } from './projectCatalog';
import type { ProjectEnvFilter, ProjectStatusFilter } from './types';

/**
 * Pure graph derivations shared by the Projects gallery and editor.
 *
 * Everything here is a function of the project and the canvas — no React, no
 * state — so the conversions, the environment rules and the card preview are
 * testable without rendering ReactFlow. (The same split as
 * `workflows/workflowEditorHelpers.ts`.)
 */

/** A v4-shaped id for a node the canvas just created. */
export function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ── Flow conversions ────────────────────────────────────────────────────────

/**
 * A saved node as a ReactFlow node.
 *
 * No `style` override: the card component owns its own size and colours, so the
 * node cannot end up with two competing sources for its background (which is how
 * the old `ENV_COLORS` background and the card's own border used to fight).
 */
export function projectNodeToFlow(node: ProjectNode): Node {
  return {
    id: node.id,
    type: 'projectNode',
    position: { x: node.x, y: node.y },
    data: { label: node.label, nodeType: node.type, config: node.config, parentId: node.parentId },
  };
}

/** A ReactFlow node back to the saved shape. */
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

// ── Environments ────────────────────────────────────────────────────────────

/**
 * The environment a canvas node belongs to, or `null` when it belongs to none.
 *
 * A node is in an environment when it *is* an environment node, or when its
 * `parentId` points at one. The same rule `useProjectEditor`'s connection
 * validation already uses, so the filter and the guard cannot disagree.
 */
export function nodeEnvironment(node: Node, nodes: Node[]): ProjectNodeEnvironment | null {
  const own = environmentFromNodeType(String(node.data?.nodeType ?? ''));
  if (own) return own;
  const parentId = node.data?.parentId as string | undefined;
  if (!parentId) return null;
  const parent = nodes.find((candidate) => candidate.id === parentId);
  if (!parent) return null;
  return environmentFromNodeType(String(parent.data?.nodeType ?? ''));
}

/**
 * True when the environment filter should fade this node out.
 *
 * A node that belongs to no environment is never dimmed — the mock makes the same
 * choice, and fading an environment-less node while filtering would imply it is
 * wrong rather than merely unassigned.
 */
export function isNodeDimmed(node: Node, nodes: Node[], environment: ProjectNodeEnvironment | 'all'): boolean {
  if (environment === 'all') return false;
  const own = nodeEnvironment(node, nodes);
  return own !== null && own !== environment;
}

/**
 * The id of the environment node for an environment, or `null` when the graph has
 * none.
 *
 * Used when a node is added while an environment filter is active: the node joins
 * that environment by parenting, which is how the model records membership.
 */
export function environmentNodeId(nodes: Node[], environment: ProjectNodeEnvironment): string | null {
  const found = nodes.find((node) => environmentFromNodeType(String(node.data?.nodeType ?? '')) === environment);
  return found?.id ?? null;
}

// ── Card derivations ────────────────────────────────────────────────────────

export interface ProjectCardStats {
  nodeCount: number;
  envCount: number;
  containerCount: number;
  resourceCount: number;
  memberCount: number;
  /** The `local` chip the mock shows for a project on this machine. */
  isLocal: boolean;
}

/** The counts the gallery card chips show, from the project's own graph. */
export function projectCardStats(project: Project): ProjectCardStats {
  const nodes = project.nodes ?? [];
  return {
    nodeCount: nodes.length,
    envCount: nodes.filter((node) => node.type.startsWith('environment.')).length,
    containerCount: nodes.filter((node) => node.type.startsWith('container.')).length,
    resourceCount: nodes.filter((node) => ['repo', 'database', 'vector.store', 'secrets'].includes(node.type)).length,
    memberCount: (project.members ?? []).length,
    isLocal: project.environment === 'local',
  };
}

export interface ProjectStatusCounts {
  all: number;
  active: number;
  paused: number;
  archived: number;
}

/** The filter-chip counts, including `all`. */
export function projectStatusCounts(projects: Project[]): ProjectStatusCounts {
  return {
    all: projects.length,
    active: projects.filter((project) => project.status === 'active').length,
    paused: projects.filter((project) => project.status === 'paused').length,
    archived: projects.filter((project) => project.status === 'archived').length,
  };
}

// ── Gallery filters ─────────────────────────────────────────────────────────

export interface ProjectFilters {
  status: ProjectStatusFilter;
  environment: ProjectEnvFilter;
  query: string;
}

/**
 * The gallery's visible projects: status chip, environment select and search.
 *
 * A pure function of the collection and the filters rather than an inline
 * `.filter()` chain, so the three predicates are testable without rendering the
 * gallery (the pattern's rule 5).
 */
export function filterProjects(projects: Project[], filters: ProjectFilters): Project[] {
  const needle = filters.query.trim().toLowerCase();
  return projects.filter((project) => {
    if (filters.status !== 'all' && project.status !== filters.status) return false;
    if (filters.environment !== 'all' && project.environment !== filters.environment) return false;
    if (!needle) return true;
    return project.name.toLowerCase().includes(needle) || project.description.toLowerCase().includes(needle);
  });
}

// ── Card preview ────────────────────────────────────────────────────────────

export interface PreviewPoint {
  x: number;
  y: number;
  /** The node type, so the thumbnail can colour each dot by its category. */
  type: string;
}

export interface PreviewSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ProjectPreview {
  points: PreviewPoint[];
  segments: PreviewSegment[];
  /** True when the project has no nodes, so the card shows "Empty canvas". */
  empty: boolean;
}

/** The saved node box the preview measures against (matches the node card). */
const NODE_BOX = { width: 190, height: 58 };

const DEFAULT_VIEW_BOX = { width: 310, height: 78 };

/**
 * The gallery thumbnail: the project's *own* graph scaled into a small viewBox.
 *
 * Deliberately not the mock's synthetic layout — the mock draws a fake graph from
 * the node count, which would show a full canvas for a project whose nodes are all
 * stacked at the origin. This is a real, if tiny, picture of the saved graph.
 */
export function projectPreviewLayout(project: Project, viewBox = DEFAULT_VIEW_BOX): ProjectPreview {
  const nodes = project.nodes ?? [];
  const edges = project.edges ?? [];
  if (nodes.length === 0) return { points: [], segments: [], empty: true };

  const pad = 10;
  const minX = Math.min(...nodes.map((node) => node.x));
  const minY = Math.min(...nodes.map((node) => node.y));
  const maxX = Math.max(...nodes.map((node) => node.x + NODE_BOX.width));
  const maxY = Math.max(...nodes.map((node) => node.y + NODE_BOX.height));
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min(1, (viewBox.width - pad * 2) / spanX, (viewBox.height - pad * 2) / spanY);
  const offsetX = (viewBox.width - spanX * scale) / 2;
  const offsetY = (viewBox.height - spanY * scale) / 2;

  const centre = (node: ProjectNode): PreviewPoint => ({
    x: offsetX + (node.x - minX) * scale + (NODE_BOX.width * scale) / 2,
    y: offsetY + (node.y - minY) * scale + (NODE_BOX.height * scale) / 2,
    type: node.type,
  });

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const segments: PreviewSegment[] = [];
  for (const edge of edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    const a = centre(from);
    const b = centre(to);
    segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  }

  return { points: nodes.map(centre), segments, empty: false };
}
