import type { Skill, SkillRun, SkillRunStatus, SkillRunTrigger, SkillSource, SkillVersion } from '@lofiaistudio/shared';

/**
 * The Skills panel's own types.
 *
 * Panel-local, so nothing here leaks into `@lofiaistudio/shared` — the same boundary the
 * Agents and Jobs panels draw. `Skill` itself is the stored record; everything below is
 * either a derived figure or a view concern.
 */

/** Which tab is open. Persisted, so reopening the panel returns to the same view. */
export type SkillPanelTab = 'installed' | 'custom' | 'categories' | 'history';

/** How the installed list is laid out. Persisted; the filters below are not. */
export type SkillViewMode = 'table' | 'grid';

/**
 * The status filter.
 *
 * Each value is a fact about the row rather than a stored flag, which is why it is a small
 * closed set: `unavailable` is a declared requirement whose runtime is not answering,
 * `never-run` is a skill with no recorded run at all (which is *not* "rarely used" — that
 * would need a window to be rare in), and `failing` needs enough runs to mean anything.
 */
export type SkillStatusFilter = 'all' | 'unavailable' | 'never-run' | 'failing' | 'disabled';

/** Sort axes. Every one is a real field or a recorded measurement. */
export type SkillSort = 'name' | 'category' | 'runs' | 'latency' | 'success';

/** The filter axes the filter bar sets and the list reads. */
export interface SkillFilters {
  tab: SkillPanelTab;
  search: string;
  /** A category name, or `''` for all. */
  category: string;
  /** An execution type, or `''` for all. */
  execution: string;
  status: SkillStatusFilter;
  starredOnly: boolean;
  sort: SkillSort;
}

/** One skill's recorded work inside the loaded window. */
export interface SkillRunStats {
  runs: number;
  completed: number;
  failed: number;
  /** Neither success nor failure: nothing was attempted. */
  skipped: number;
  /** completed ÷ (completed + failed), or `null` when nothing finished either way. */
  successRate: number | null;
  /** Mean duration over the runs that measured one. */
  avgDurationMs: number | null;
  /** How many runs measured a duration — the rest are unknown, not zero. */
  measuredDurations: number;
  /** Runs per day across the window, oldest first. */
  series: number[];
  /** Newest run in the window, for "last run". */
  lastRunAt?: string;
  lastRunStatus?: SkillRunStatus;
  /** Every trigger seen in the window, so a row can say where its runs came from. */
  triggers: SkillRunTrigger[];
}

/** What references a skill. Every field is a real lookup, never a stored counter. */
export interface SkillAssociations {
  /** Agents whose `skillIds` include it. */
  agents: number;
  agentNames: string[];
  /** Workflows whose graph has a `skill` node pointing at it. */
  workflows: number;
  workflowNames: string[];
  /** Agents + workflows — what the old `usedBy` field claimed to be. */
  total: number;
}

/** Why a skill cannot run right now, when it cannot. */
export interface SkillAvailability {
  /** The runtime id the skill declares it needs, when it declares one. */
  requires?: string;
  /** True when that runtime is not answering (or is not configured at all). */
  unavailable: boolean;
  /** One line explaining the state, for the table and the editor. */
  reason: string;
}

/** A skill with everything the panel derives about it, assembled once. */
export interface SkillEntry {
  skill: Skill;
  stats: SkillRunStats;
  associations: SkillAssociations;
  availability: SkillAvailability;
  /** The newest published version, when the skill has one. */
  version?: SkillVersion;
  /** True when the stored skill no longer matches its newest version. */
  editedSinceVersion: boolean;
  isStarred: boolean;
}

/** A KPI tile. Deltas are only set where a previous window really has a baseline. */
export interface SkillKpi {
  key: 'installed' | 'runs' | 'quality' | 'latency' | 'unavailable' | 'never-run';
  label: string;
  value: string;
  detail: string;
  delta: number | null;
  tone: 'accent' | 'cyan' | 'green' | 'amber' | 'red' | 'purple';
}

/**
 * One row of the "needs attention" card.
 *
 * `action` is deliberately part of the type: a row that cannot offer a real action is not
 * rendered at all, rather than rendered with a button that does nothing.
 */
export interface SkillAttentionRow {
  id: string;
  kind: 'unavailable' | 'never-run' | 'failing' | 'disabled';
  tone: 'ok' | 'warn' | 'err' | 'muted' | 'accent';
  /** The headline, e.g. "3 skills need ComfyUI". */
  title: string;
  /** The supporting line — what it means, not what to do. */
  detail: string;
  action?: { label: string; skillId?: string };
}

/** The new-skill chooser's four starting points. */
export type SkillTemplateId = 'describe' | 'http' | 'comfyui' | 'blank';

/** A recorded run, with the skill's name resolved for display. */
export interface SkillRunRow extends SkillRun {
  /** The skill's current name, or the name recorded on the run when it is gone. */
  displayName: string;
}

/** Re-exported so a consumer of this module does not have to reach into `shared` for them. */
export type { Skill, SkillRun, SkillRunStatus, SkillRunTrigger, SkillSource, SkillVersion };
