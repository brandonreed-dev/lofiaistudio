import type { ProjectNodeType } from '@lofiaistudio/shared';

/** The palette a project's top border is chosen from. */
export const PROJECT_COLORS = ['#7c5cff', '#0ea5e9', '#12a36b', '#e08a1e', '#e0449c', '#8e3fd1'] as const;

export const DEFAULT_PROJECT_COLOR = PROJECT_COLORS[0];

/**
 * The project node catalogue: one pure table of "what a node type looks like".
 *
 * Category, colour and label used to live in `parts/projectShared.tsx` next to the
 * ReactFlow node component, which meant the palette, the canvas and the inspector
 * each knew a different subset (and `NodeConfigEditors` a fourth). This module is
 * the single source: no JSX, no icons, no React — so it is trivially unit-tested
 * and can be imported by anything. `projectNodeCard.tsx` keeps only the icons and
 * the node component and reads its colours from here.
 *
 * The same split the Workflows panel uses (`nodeCatalog.ts` / `nodeCard.tsx`).
 */

export type ProjectNodeCategory = 'environment' | 'container' | 'resource' | 'compute' | 'network';

export interface ProjectNodeCategoryMeta {
  label: string;
  /** Accent colour for the node head, the picker icon and the card chip. */
  color: string;
}

export const PROJECT_NODE_CATEGORY_META: Record<ProjectNodeCategory, ProjectNodeCategoryMeta> = {
  environment: { label: 'Environments', color: '#2f9e5b' },
  container: { label: 'Containers', color: '#7c5cff' },
  resource: { label: 'Resources', color: '#14a3c7' },
  compute: { label: 'Compute', color: '#e0449c' },
  network: { label: 'Network', color: '#0fa97f' },
};

/** Picker / palette section order. */
export const PROJECT_NODE_CATEGORY_ORDER: ProjectNodeCategory[] = [
  'environment',
  'container',
  'resource',
  'compute',
  'network',
];

interface ProjectNodeTypeMeta {
  category: ProjectNodeCategory;
  label: string;
}

/** Every project node type, in the order the picker shows them. */
export const PROJECT_NODE_TYPE_META: Record<ProjectNodeType, ProjectNodeTypeMeta> = {
  'environment.dev': { category: 'environment', label: 'Dev Environment' },
  'environment.staging': { category: 'environment', label: 'Staging Environment' },
  'environment.prod': { category: 'environment', label: 'Prod Environment' },
  'container.data': { category: 'container', label: 'Data Container' },
  'container.compute': { category: 'container', label: 'Compute Container' },
  repo: { category: 'resource', label: 'Repository' },
  database: { category: 'resource', label: 'Database' },
  'vector.store': { category: 'resource', label: 'Vector Store' },
  secrets: { category: 'resource', label: 'Secrets / Vault' },
  service: { category: 'compute', label: 'Service' },
  'workflow.ref': { category: 'compute', label: 'Workflow Ref' },
  'agent.ref': { category: 'compute', label: 'Agent Ref' },
  endpoint: { category: 'network', label: 'Endpoint' },
  deployment: { category: 'network', label: 'Deployment' },
};

/** The category a node type belongs to; unknown types read as `resource`. */
export function projectNodeCategory(nodeType: string): ProjectNodeCategory {
  return (PROJECT_NODE_TYPE_META as Record<string, ProjectNodeTypeMeta>)[nodeType]?.category ?? 'resource';
}

/** The human label for a node type; unknown types read as the raw type. */
export function projectNodeTypeLabel(nodeType: string): string {
  return (PROJECT_NODE_TYPE_META as Record<string, ProjectNodeTypeMeta>)[nodeType]?.label ?? nodeType;
}

/** The accent colour for a node type, via its category. */
export function projectNodeColor(nodeType: string): string {
  return PROJECT_NODE_CATEGORY_META[projectNodeCategory(nodeType)].color;
}

/** True when the string is one of the project node types. */
export function isProjectNodeType(value: string): value is ProjectNodeType {
  return value in PROJECT_NODE_TYPE_META;
}

// ── Known projects ───────────────────────────────────────────────────────────

/**
 * The self-referential project the server seeds (`apps/server/src/seed`).
 *
 * The server's `LOFIAISTUDIO_PROJECT_ID` is the canonical value, but the server
 * seed is not importable from the web bundle, so the id is named once here and
 * every "this is the reference project" check reads it — rather than the literal
 * being repeated at each call site.
 */
export const REFERENCE_PROJECT_ID = 'project-lofiaistudio';

// ── Environments ─────────────────────────────────────────────────────────────

/** The three per-node environments, as they appear in a node type suffix. */
export type ProjectNodeEnvironment = 'dev' | 'staging' | 'prod';

export interface ProjectNodeEnvironmentMeta {
  label: string;
  /** Badge colour, matching the mock's environment chips. */
  color: string;
}

export const PROJECT_NODE_ENVIRONMENT_META: Record<ProjectNodeEnvironment, ProjectNodeEnvironmentMeta> = {
  dev: { label: 'dev', color: '#2f9e5b' },
  staging: { label: 'staging', color: '#d9822b' },
  prod: { label: 'prod', color: '#e5484d' },
};

export const PROJECT_NODE_ENVIRONMENTS: ProjectNodeEnvironment[] = ['dev', 'staging', 'prod'];

/** The environment a node type names, or `null` for a non-environment type. */
export function environmentFromNodeType(nodeType: string): ProjectNodeEnvironment | null {
  if (!nodeType.startsWith('environment.')) return null;
  const suffix = nodeType.slice('environment.'.length);
  return suffix in PROJECT_NODE_ENVIRONMENT_META ? (suffix as ProjectNodeEnvironment) : null;
}

// ── Project-level environment (the Project entity's own field) ───────────────

export type ProjectEnvironment = 'local' | 'staging' | 'production';

export const PROJECT_ENVIRONMENT_META: Record<ProjectEnvironment, { label: string }> = {
  local: { label: 'Local' },
  staging: { label: 'Staging' },
  production: { label: 'Production' },
};

export const PROJECT_ENVIRONMENTS: ProjectEnvironment[] = ['local', 'staging', 'production'];

// ── Palette / picker ─────────────────────────────────────────────────────────

export interface ProjectPaletteEntry {
  type: ProjectNodeType;
  label: string;
  category: ProjectNodeCategory;
}

/**
 * The catalogue as picker rows. Derived from {@link PROJECT_NODE_TYPE_META} rather
 * than kept as a second hand-maintained list, so a new node type cannot be added
 * to one and forgotten in the other.
 */
export const PROJECT_PALETTE_ENTRIES: ProjectPaletteEntry[] = (
  Object.keys(PROJECT_NODE_TYPE_META) as ProjectNodeType[]
).map((type) => ({
  type,
  label: PROJECT_NODE_TYPE_META[type].label,
  category: PROJECT_NODE_TYPE_META[type].category,
}));

/** Case-insensitive filter over a node type and its label. */
export function filterProjectPaletteEntries(entries: ProjectPaletteEntry[], query: string): ProjectPaletteEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter(
    (entry) => entry.type.toLowerCase().includes(needle) || entry.label.toLowerCase().includes(needle),
  );
}

export interface ProjectPaletteGroup {
  category: ProjectNodeCategory;
  label: string;
  color: string;
  items: ProjectPaletteEntry[];
}

/** Group entries into their category sections, in palette order, dropping empties. */
export function groupProjectPaletteEntries(entries: ProjectPaletteEntry[]): ProjectPaletteGroup[] {
  return PROJECT_NODE_CATEGORY_ORDER.map((category) => ({
    category,
    label: PROJECT_NODE_CATEGORY_META[category].label,
    color: PROJECT_NODE_CATEGORY_META[category].color,
    items: entries.filter((entry) => entry.category === category),
  })).filter((group) => group.items.length > 0);
}
