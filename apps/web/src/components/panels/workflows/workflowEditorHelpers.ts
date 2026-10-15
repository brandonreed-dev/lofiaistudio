import type { Workflow, WorkflowRun } from '@lofiaistudio/shared';
import type { Node, Edge } from '@xyflow/react';
import { nodeTypeLabel } from './nodeCatalog';
import type { NodeRunStatus } from './types';

/**
 * Pure derivations shared by the workflow editor's parts.
 *
 * Everything here is a function of the run records and the canvas — no React, no
 * state — so the editor's honesty rules ("what did this run actually do?") are
 * testable without rendering ReactFlow.
 */

// ── Runs → editor state ─────────────────────────────────────────────────────

/** The newest run per workflow id. */
export function lastRunByWorkflow(runs: WorkflowRun[]): Map<string, WorkflowRun> {
  const latest = new Map<string, WorkflowRun>();
  for (const run of runs) {
    const current = latest.get(run.workflowId);
    if (!current || run.startedAt > current.startedAt) latest.set(run.workflowId, run);
  }
  return latest;
}

/** Wall-clock duration of a run, or `null` while it is still running. */
export function runDurationMs(run: WorkflowRun): number | null {
  if (!run.completedAt) return null;
  const started = Date.parse(run.startedAt);
  const completed = Date.parse(run.completedAt);
  if (Number.isNaN(started) || Number.isNaN(completed)) return null;
  return Math.max(0, completed - started);
}

/** Compact duration for logs and run rows (`820ms`, `1.8s`, `2m 4s`). */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/**
 * What the run says about each node.
 *
 * `WorkflowRun.output` is keyed by node id, so a node that produced output is
 * `ok` (or `skipped` when the runner recorded `{ skipped: true, reason }`). A node
 * with **no** entry is `idle` — which is not a failure: the runner emits no output
 * for `trigger.*`, `logic.*` and `utility.*` nodes at all. Only a failed run turns
 * a missing entry into `error`, and the log words it as "did not complete"
 * because a node absent from a failed run either failed or never ran.
 */
export function nodeStatusesFromRun(run: WorkflowRun, nodeIds: string[]): Map<string, NodeRunStatus> {
  const statuses = new Map<string, NodeRunStatus>();
  const output = run.output ?? {};
  for (const id of nodeIds) {
    const value = output[id];
    if (value === undefined) {
      statuses.set(id, run.status === 'running' ? 'running' : run.status === 'failed' ? 'error' : 'idle');
      continue;
    }
    const skipped = typeof value === 'object' && value !== null && (value as { skipped?: unknown }).skipped === true;
    statuses.set(id, skipped ? 'skipped' : 'ok');
  }
  return statuses;
}

/** The skip reason the runner recorded for a node, if any. */
export function nodeSkipReason(run: WorkflowRun, nodeId: string): string | null {
  const value = run.output?.[nodeId];
  if (typeof value !== 'object' || value === null) return null;
  const reason = (value as { reason?: unknown }).reason;
  return typeof reason === 'string' ? reason : null;
}

/** The per-node output a run recorded, or `null` when it recorded none. */
export function nodeOutput(run: WorkflowRun, nodeId: string): Record<string, unknown> | null {
  const value = run.output?.[nodeId];
  if (typeof value !== 'object' || value === null) return null;
  return value as Record<string, unknown>;
}

/** Execution log lines derived from a run record (never a live tail). */
export function executionLogFromRun(run: WorkflowRun, nodes: { id: string; label: string; type: string }[]): string[] {
  const lines: string[] = [];
  const started = Date.parse(run.startedAt);
  const startedLabel = Number.isNaN(started) ? run.startedAt : new Date(started).toLocaleString();
  lines.push(`▶ ${run.workflowName} · ${run.trigger} · ${startedLabel}`);

  const statuses = nodeStatusesFromRun(
    run,
    nodes.map((node) => node.id),
  );

  for (const node of nodes) {
    const status = statuses.get(node.id) ?? 'idle';
    const type = nodeTypeLabel(node.type);
    if (status === 'ok') lines.push(`  ✓ ${node.label} (${type})`);
    else if (status === 'skipped') {
      const reason = nodeSkipReason(run, node.id);
      lines.push(`  ⚠ ${node.label} — skipped${reason ? `: ${reason}` : ''}`);
    } else if (status === 'error') lines.push(`  ✕ ${node.label} — did not complete`);
    else if (status === 'running') lines.push(`  … ${node.label}`);
    else lines.push(`  · ${node.label} — no output recorded`);
  }

  const duration = runDurationMs(run);
  lines.push(duration === null ? `■ ${run.status}` : `■ ${run.status} in ${formatDuration(duration)}`);
  if (run.error) lines.push(`  ! ${run.error}`);
  return lines;
}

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
 * True when the canvas no longer matches the saved workflow.
 *
 * Compares ids, types, labels, rounded positions and config content — so panning
 * the viewport or ReactFlow re-ordering the arrays does not count as a change,
 * while dragging a node does.
 */
export function isFlowDirty(workflow: Workflow, nodes: Node[], edges: Edge[]): boolean {
  const saved = stableStringify({
    nodes: workflow.nodes
      .map((node) => ({
        id: node.id,
        type: node.type,
        label: node.label,
        x: Math.round(node.x),
        y: Math.round(node.y),
        config: stableStringify(node.config ?? {}),
      }))
      .sort(byId),
    edges: workflow.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to })).sort(byId),
  });

  const current = stableStringify({
    nodes: nodes
      .map((node) => ({
        id: node.id,
        type: String(node.data?.nodeType ?? ''),
        label: String(node.data?.label ?? ''),
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
        config: stableStringify(node.data?.config ?? {}),
      }))
      .sort(byId),
    edges: edges.map((edge) => ({ id: edge.id, from: edge.source, to: edge.target })).sort(byId),
  });

  return saved !== current;
}

// ── Summaries ───────────────────────────────────────────────────────────────

/** Node/edge counts for a card or a header. */
export function workflowSummary(workflow: Workflow): { nodeCount: number; edgeCount: number } {
  return { nodeCount: workflow.nodes.length, edgeCount: workflow.edges.length };
}

/** A run's status as a display label (`completed` reads as `success`). */
export function runStatusLabel(status: WorkflowRun['status']): string {
  return status === 'completed' ? 'success' : status;
}
