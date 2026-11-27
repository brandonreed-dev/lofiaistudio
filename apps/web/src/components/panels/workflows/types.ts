/**
 * Panel-local types for the Workflows panel.
 *
 * These live here rather than in `workflowHelpers.ts` so the pure helper module
 * stays about behaviour and the shared shapes have one home (see
 * `docs/panel-refactor-pattern.md`, "File layout").
 */

/**
 * The panel's top-level tabs.
 *
 * There is deliberately **no marketplace tab**. The one this replaced rendered a single
 * hard-coded workflow as "1 available" and installed it client-side — the same
 * fixture-as-feature shape the Skills panel removed. A real marketplace needs a registry
 * (roadmap: community features), and until then the tab is absent rather than pretending.
 *
 * The list is the validation source for the persisted tab as well, so a value written by
 * an older build (or a hand-edited store) cannot land the panel on a tab that renders
 * nothing.
 */
export const WORKFLOW_TABS = ['all', 'editor', 'categories', 'history', 'triggers', 'versions'] as const;

export type WorkflowTab = (typeof WORKFLOW_TABS)[number];

/** How the All-workflows list is laid out. Persisted like the Models/Skills view mode. */
export type WorkflowViewMode = 'grid' | 'list';

/** True when a persisted value is still a tab this build renders. */
export function isWorkflowTab(value: unknown): value is WorkflowTab {
  return typeof value === 'string' && (WORKFLOW_TABS as readonly string[]).includes(value);
}

/**
 * Normalise a persisted tab.
 *
 * `runs` was renamed to `history`; a store written before the rename must land on the new tab
 * rather than falling back to the default, which would hide the run list the user left open.
 */
export function normaliseWorkflowTab(value: unknown): WorkflowTab | null {
  if (value === 'runs') return 'history';
  return isWorkflowTab(value) ? value : null;
}

/** The editor inspector's tabs. */
export type InspectorTab = 'parameters' | 'settings' | 'output';

/**
 * What the last run says about one node.
 *
 * `running` is real: a scheduled or webhook run can be in flight while the
 * editor is open. `error` is deliberately not more precise than the API allows —
 * a node missing from a failed run's output either failed or never ran, and the
 * log says exactly that instead of guessing.
 */
export type NodeRunStatus = 'idle' | 'running' | 'ok' | 'skipped' | 'error';

/** The editor's current selection; `null` means the pane is deselected. */
export type EditorSelection = { kind: 'node' | 'edge'; id: string } | null;
