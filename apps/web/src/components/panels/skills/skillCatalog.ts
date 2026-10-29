import type { Skill, SkillRunStatus, SkillRunTrigger } from '@lofiaistudio/shared';
import { SKILL_EXECUTION_TYPES } from '@lofiaistudio/shared';
import type { SkillKpi, SkillSort, SkillStatusFilter, SkillTemplateId } from './types';

/**
 * The panel's pure tables: colours, labels, hints and the new-skill starting points.
 *
 * No JSX and no React, so it is trivially unit-tested and can be imported by the table, the
 * grid, the filter bar and the editor without any of them owning a second copy of the same
 * table (the `agentCatalog` rule).
 */

/** The execution types a skill can declare, taken from the stored union. */
export type SkillExecutionType = NonNullable<Skill['executionType']>;

/**
 * The palette a category chip can use.
 *
 * There is deliberately **no category → colour map**: `Skill.category` is a free string the
 * user can invent, so a hand-written table would cover the names the app happens to write
 * today and leave every other category colourless. {@link categoryColour} hashes the name
 * instead, which gives any category a stable colour with nothing to maintain.
 */
export const SKILL_CATEGORY_PALETTE: ReadonlyArray<string> = [
  'var(--accent)',
  'var(--blue)',
  'var(--green)',
  'var(--amber)',
  'var(--pink)',
  'var(--accent-2)',
];

/**
 * A stable colour for a category name.
 *
 * Stable is the whole requirement: the same category must look the same in the table, the
 * grid, the filter pills and the editor. Because it is a hash rather than a lookup, two
 * categories *can* share a colour — the chip's text carries the meaning and the colour is
 * decoration.
 */
export function categoryColour(category: string): string {
  const name = category || 'Uncategorised';
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    // `| 0` keeps it a 32-bit int, so the result cannot depend on float precision.
    hash = (hash * 31 + name.charCodeAt(index)) | 0;
  }
  return SKILL_CATEGORY_PALETTE[Math.abs(hash) % SKILL_CATEGORY_PALETTE.length]!;
}

export interface SkillExecutionMeta {
  label: string;
  colour: string;
  /** One line explaining what actually happens, for the editor. */
  hint: string;
}

/**
 * What each execution type means, including what this build cannot do.
 *
 * The `internal` hint is the important one: there is no executor for an internal skill in
 * either the workflow runner or the agent tool loop, so the panel says so rather than
 * implying it runs. `studio` is the kind that *does* run inside this app — it names an
 * operation from `STUDIO_OPERATIONS`, and the operation is what decides whether a model or a
 * connection is needed.
 */
export const SKILL_EXECUTION_META: Record<SkillExecutionType, SkillExecutionMeta> = {
  http: {
    label: 'HTTP',
    colour: 'var(--blue)',
    hint: 'Calls a URL. {placeholders} in the endpoint are filled from the run inputs.',
  },
  workflow: {
    label: 'Workflow',
    colour: 'var(--amber)',
    hint: 'Triggers a workflow and records that it fired. The nested run keeps its own duration.',
  },
  studio: {
    label: 'Studio',
    colour: 'var(--accent)',
    hint: 'Runs one operation inside this Studio — a completion, a board card, a vector search.',
  },
  internal: {
    label: 'Internal',
    colour: 'var(--text-2)',
    hint: 'No executor in this build — a run is recorded as skipped rather than executed.',
  },
};

/**
 * The execution types, in the order the editor offers them.
 *
 * The shared list, not a second copy: the server's validator refuses exactly what this offers,
 * so a kind cannot be selectable in the panel and rejected by the API.
 */
export const SKILL_EXECUTION_ORDER: ReadonlyArray<SkillExecutionType> = SKILL_EXECUTION_TYPES;

/** The sort options. Every one is a real field or a recorded measurement. */
export const SKILL_SORT_OPTIONS: ReadonlyArray<{ value: SkillSort; label: string }> = [
  { value: 'name', label: 'Name' },
  { value: 'category', label: 'Category' },
  { value: 'runs', label: 'Runs' },
  { value: 'latency', label: 'Latency' },
  { value: 'success', label: 'Success rate' },
];

/**
 * The status filter's options.
 *
 * Each is a fact about the row, and each is only *offered* when at least one skill matches —
 * a filter that can match nothing is a dead end (the Jobs panel's rule).
 */
export const SKILL_STATUS_META: Record<SkillStatusFilter, { label: string; hint: string }> = {
  all: { label: 'Any status', hint: '' },
  unavailable: { label: 'Unavailable', hint: 'Needs a runtime that is not answering.' },
  'never-run': { label: 'Never run', hint: 'No recorded run at all — not "rarely used".' },
  failing: { label: 'Below 90% success', hint: 'At least three finished runs, and a rate below 90%.' },
  disabled: { label: 'Disabled', hint: 'Installed but switched off, so nothing can run it.' },
};

/** The status filter values, in the order the select shows them. */
export const SKILL_STATUS_ORDER: ReadonlyArray<SkillStatusFilter> = [
  'all',
  'unavailable',
  'never-run',
  'failing',
  'disabled',
];

/** How a run ended, as a chip. `skipped` is neither success nor failure. */
export const SKILL_RUN_STATUS_META: Record<SkillRunStatus, { label: string; colour: string }> = {
  completed: { label: 'success', colour: 'var(--green)' },
  failed: { label: 'failed', colour: 'var(--red)' },
  skipped: { label: 'skipped', colour: 'var(--text-2)' },
};

/** What ran a skill. Recorded, never inferred. */
export const SKILL_TRIGGER_META: Record<SkillRunTrigger, { label: string; hint: string }> = {
  panel: { label: 'Panel', hint: 'A Test run from this panel.' },
  workflow: { label: 'Workflow', hint: 'A workflow node.' },
  agent: { label: 'Agent', hint: 'An agent calling it as a tool.' },
};

/** The KPI card tones, so a card and its sparkline agree. */
export const SKILL_KPI_TONES: Record<SkillKpi['tone'], string> = {
  accent: 'var(--accent)',
  cyan: 'var(--accent-2)',
  green: 'var(--green)',
  amber: 'var(--amber)',
  red: 'var(--red)',
  purple: 'var(--accent)',
};

/**
 * The new-skill starting points.
 *
 * Four cards, because four different things are actually possible: describe one and let the
 * local text model draft it, wrap an HTTP endpoint, import a ComfyUI node class, or start
 * blank. Each lands in the same editor, so a template is a starting point rather than a
 * committed record.
 */
export const SKILL_TEMPLATES: ReadonlyArray<{ id: SkillTemplateId; name: string; summary: string }> = [
  { id: 'describe', name: 'Describe it', summary: 'Let the local model draft the definition' },
  { id: 'http', name: 'From an HTTP endpoint', summary: 'Wrap an API with a URL template' },
  { id: 'comfyui', name: 'From a ComfyUI node', summary: 'Import a node class as a skill' },
  { id: 'blank', name: 'Blank skill', summary: 'Define the inputs and execution by hand' },
];

/**
 * The naming convention, as a *hint* rather than a rule.
 *
 * `category.action` is what makes a skill list readable, and it is what every skill the app
 * itself writes uses. It cannot be enforced: rows written before it existed (and anything an
 * agent created from a sentence) do not match it, and refusing them would make an existing
 * skill uneditable. So the editor warns and the save still works.
 */
export const SKILL_NAME_HINT = 'category.action — e.g. domain.check_availability';
const SKILL_NAME_PATTERN = /^[a-z0-9]+(\.[a-z0-9_]+)+$/i;

/** The warning to show for a name that does not follow the convention, or `undefined`. */
export function skillNameHintProblem(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the skill a name.';
  return SKILL_NAME_PATTERN.test(trimmed) ? undefined : `Names usually look like ${SKILL_NAME_HINT}`;
}
