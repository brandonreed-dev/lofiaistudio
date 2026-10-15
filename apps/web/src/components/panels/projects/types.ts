/**
 * Panel-local types for the Projects panel.
 *
 * These live here rather than in the helper modules so the pure helpers stay about
 * behaviour and the shared shapes have one home (see
 * `docs/panel-refactor-pattern.md`, "File layout").
 */

import type { ProjectEnvironment, ProjectNodeEnvironment } from './projectCatalog';

/** The gallery's layout toggle. */
export type ProjectGalleryView = 'grid' | 'list';

/** The status filter chips above the gallery. */
export type ProjectStatusFilter = 'all' | 'active' | 'paused' | 'archived';

/** The gallery's project-level environment filter. */
export type ProjectEnvFilter = 'all' | ProjectEnvironment;

/** The editor's per-node environment filter. */
export type EditorEnvFilter = 'all' | ProjectNodeEnvironment;

/** The editor's current selection; `null` means the pane is deselected. */
export type EditorSelection = { kind: 'node' | 'edge'; id: string } | null;
