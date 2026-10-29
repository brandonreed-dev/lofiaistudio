import type { WorkflowNodeType } from '@lofiaistudio/shared';
import { isWorkflowNodeType as isSharedWorkflowNodeType } from '@lofiaistudio/shared';

/**
 * The node catalogue: one pure table of "what a node type looks like".
 *
 * Colour and category used to live in `palette.tsx` next to the ReactFlow node
 * component, which meant the palette, the canvas and the inspector each knew a
 * different subset. This module is the single source: no JSX, no icons, no
 * React — so it is trivially unit-tested and can be imported by anything.
 * `palette.tsx` keeps only the icons and the node component and reads its
 * colours from here.
 */

export type NodeCategory = 'trigger' | 'model' | 'skill' | 'logic' | 'output' | 'utility' | 'agent';

export interface NodeCategoryMeta {
  label: string;
  /** Accent colour for the node head, the palette icon and the category dot. */
  color: string;
}

export const NODE_CATEGORY_META: Record<NodeCategory, NodeCategoryMeta> = {
  trigger: { label: 'Trigger', color: '#12a36b' },
  model: { label: 'Model', color: '#e0449c' },
  skill: { label: 'Skill', color: '#7c5cff' },
  logic: { label: 'Logic', color: '#2f8fe0' },
  output: { label: 'Output', color: '#e08a1e' },
  utility: { label: 'Utility', color: '#6b7190' },
  agent: { label: 'Agent', color: '#e0577a' },
};

/** Palette / picker section order. */
export const NODE_CATEGORY_ORDER: NodeCategory[] = ['trigger', 'model', 'skill', 'logic', 'output', 'utility', 'agent'];

interface NodeTypeMeta {
  category: NodeCategory;
  label: string;
}

/** Every executable node type, in the order the picker shows them. */
export const NODE_TYPE_META: Record<WorkflowNodeType, NodeTypeMeta> = {
  'trigger.manual': { category: 'trigger', label: 'Manual trigger' },
  'trigger.schedule': { category: 'trigger', label: 'Schedule' },
  'model.text': { category: 'model', label: 'Text LLM' },
  'model.image': { category: 'model', label: 'Image generation' },
  'model.video': { category: 'model', label: 'Video generation' },
  'model.audio.tts': { category: 'model', label: 'Voice synthesizer' },
  'model.audio.stt': { category: 'model', label: 'Speech to text' },
  skill: { category: 'skill', label: 'Skill' },
  'logic.branch': { category: 'logic', label: 'Branch' },
  'logic.loop': { category: 'logic', label: 'Loop' },
  'logic.transform': { category: 'logic', label: 'Transform' },
  'logic.merge': { category: 'logic', label: 'Merge' },
  'output.note': { category: 'output', label: 'Note' },
  'output.toast': { category: 'output', label: 'Toast notification' },
  'output.file': { category: 'output', label: 'Save to file' },
  'output.database': { category: 'output', label: 'Save to database' },
  'output.email': { category: 'output', label: 'Email' },
  'utility.comment': { category: 'utility', label: 'Comment' },
  'utility.subworkflow': { category: 'utility', label: 'Sub-workflow' },
  'utility.http': { category: 'utility', label: 'HTTP request' },
  'agent.ref': { category: 'agent', label: 'Agent' },
};

/** The category a node type belongs to; unknown types read as `utility`. */
export function nodeCategory(nodeType: string): NodeCategory {
  return (NODE_TYPE_META as Record<string, NodeTypeMeta>)[nodeType]?.category ?? 'utility';
}

/** The human label for a node type; unknown types read as the raw type. */
export function nodeTypeLabel(nodeType: string): string {
  return (NODE_TYPE_META as Record<string, NodeTypeMeta>)[nodeType]?.label ?? nodeType;
}

/** The accent colour for a node type, via its category. */
export function nodeColor(nodeType: string): string {
  return NODE_CATEGORY_META[nodeCategory(nodeType)].color;
}

/** True when the string is one of the executable node types. */
export function isWorkflowNodeType(value: string): value is WorkflowNodeType {
  // The shared guard, so the editor and the server's bundle loader cannot disagree about which
  // types exist. This module keeps the *labels*; `WORKFLOW_NODE_TYPES` is the list.
  return isSharedWorkflowNodeType(value);
}

export interface PaletteEntry {
  type: string;
  label: string;
  category: NodeCategory;
}

/**
 * The catalogue as picker rows. Derived from {@link NODE_TYPE_META} rather than
 * kept as a second hand-maintained list, so a new node type cannot be added to
 * one and forgotten in the other.
 */
export const PALETTE_ENTRIES: PaletteEntry[] = (Object.keys(NODE_TYPE_META) as WorkflowNodeType[]).map((type) => ({
  type,
  label: NODE_TYPE_META[type].label,
  category: NODE_TYPE_META[type].category,
}));

/** Case-insensitive filter over a node type and its label. */
export function filterPaletteEntries(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter(
    (entry) => entry.type.toLowerCase().includes(needle) || entry.label.toLowerCase().includes(needle),
  );
}

export interface PaletteGroup {
  category: NodeCategory;
  label: string;
  color: string;
  items: PaletteEntry[];
}

/** Group entries into their category sections, in palette order, dropping empties. */
export function groupPaletteEntries(entries: PaletteEntry[]): PaletteGroup[] {
  return NODE_CATEGORY_ORDER.map((category) => ({
    category,
    label: NODE_CATEGORY_META[category].label,
    color: NODE_CATEGORY_META[category].color,
    items: entries.filter((entry) => entry.category === category),
  })).filter((group) => group.items.length > 0);
}
