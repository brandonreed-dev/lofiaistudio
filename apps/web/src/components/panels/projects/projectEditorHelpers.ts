import type { Project } from '@lofiaistudio/shared';
import type { Edge, Node } from '@xyflow/react';
import { flowToProjectNode } from './projectGraphHelpers';

/**
 * Pure derivations for the project editor: is the canvas dirty, and what does an
 * export contain.
 *
 * No React and no state, so the editor's honesty rules ("does this differ from
 * what is saved?") are testable without rendering ReactFlow — the same split as
 * `workflows/workflowEditorHelpers.ts`.
 */

// ── Dirty tracking ──────────────────────────────────────────────────────────

/** JSON with object keys sorted, so key order never reads as a change. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * True when the canvas no longer matches the saved project.
 *
 * Compares ids, types, labels, rounded positions, `parentId` and config content —
 * so panning the viewport or ReactFlow re-ordering the arrays does not count as a
 * change, while dragging a node or renaming it does.
 */
export function isFlowDirty(project: Project, nodes: Node[], edges: Edge[]): boolean {
  const saved = stableStringify({
    nodes: (project.nodes ?? [])
      .map((node) => ({
        id: node.id,
        type: node.type,
        label: node.label,
        x: Math.round(node.x),
        y: Math.round(node.y),
        parentId: node.parentId ?? null,
        config: stableStringify(node.config ?? {}),
      }))
      .sort(byId),
    edges: (project.edges ?? []).map((edge) => ({ id: edge.id, from: edge.from, to: edge.to })).sort(byId),
  });

  const current = stableStringify({
    nodes: nodes
      .map((node) => ({
        id: node.id,
        type: String(node.data?.nodeType ?? ''),
        label: String(node.data?.label ?? ''),
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        parentId: (node.data?.parentId as string | undefined) ?? null,
        config: stableStringify(node.data?.config ?? {}),
      }))
      .sort(byId),
    edges: edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target })).sort(byId),
  });

  return saved !== current;
}

// ── Export ──────────────────────────────────────────────────────────────────

/** The project as a JSON export: the saved shape, with the canvas' current graph. */
export function projectExportPayload(project: Project, nodes: Node[], edges: Edge[]): Project {
  return {
    ...project,
    nodes: nodes.map(flowToProjectNode),
    edges: edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target })),
  };
}
