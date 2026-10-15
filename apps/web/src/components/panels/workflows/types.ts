/**
 * Panel-local types for the Workflows panel.
 *
 * These live here rather than in `workflowHelpers.ts` so the pure helper module
 * stays about behaviour and the shared shapes have one home (see
 * `docs/panel-refactor-pattern.md`, "File layout").
 */

/** The panel's top-level tabs. */
export type WorkflowTab = 'editor' | 'all' | 'marketplace' | 'categories' | 'runs' | 'triggers' | 'versions';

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
