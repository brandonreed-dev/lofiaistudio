// ============================================
// Skill Types
// ============================================

import type { SkillExecutionType } from '../skillExecution.js';
import type { StudioOperation } from '../studioOperations.js';
import type { ProjectScope } from '../projects.js';

/**
 * How a skill got here.
 *
 * Stored rather than guessed, because the panel's "Custom" tab is a real filter over
 * it: a skill this Studio wrote by hand is a different thing from one the ComfyUI
 * importer materialised for a node class, and there is no way to tell them apart
 * from the row's other fields.
 */
export type SkillSource = 'seed' | 'imported' | 'comfyui' | 'user';

export interface Skill {
  id: string;
  name: string;
  category: string;
  description: string;
  /**
   * A **declared** cost note — "Free", "Paid API" — and not a measurement.
   *
   * The only one of the four figures this type used to carry that survived: `usedBy` was written
   * as `Math.max(usedBy, 1)` by the workflow runner (a 0/1 flag dressed as a count, and not a count
   * of what references the skill — that is now derived from agents' `skillIds` and workflow `skill`
   * nodes), `runs7d` was a window count stored on the row that only workflow nodes ever bumped and
   * nothing ever reset, and `avgLatency` was a hand-typed label the old panel sorted
   * lexicographically. All three are gone; the recorded `skillRuns` collection is the measurement,
   * and the editor shows this field as a declared note rather than as a column.
   */
  cost: string;
  enabled: boolean;
  executionType?: SkillExecutionType;
  /**
   * The Studio operation a `studio` skill performs (`studioOperations.ts`).
   *
   * Only read when `executionType === 'studio'`. What the operation *needs* — a model, a
   * connected mailbox, a vector collection — is declared on the operation rather than here, so
   * a skill row cannot claim one requirement while the executor assumes another.
   */
  operation?: StudioOperation;
  endpoint?: string;
  method?: 'GET' | 'POST';
  workflowId?: string;
  configSchema?: Record<string, unknown>;
  runInputDefaults?: Record<string, unknown>;
  /**
   * The runtime this skill needs to work, when it needs one.
   *
   * Declared, never inferred from the name: the panel matches it against the real
   * runtime list, so "unavailable" is a fact about a service that is actually
   * offline rather than a guess from a `comfyui.` prefix.
   */
  requires?: string;
  /** Provenance — what the panel's "Custom" tab filters on. */
  source?: SkillSource;
  /**
   * The `projects` row this skill belongs to.
   *
   * Absent is **not** "global": an unattributed skill resolves to `Internal` (strict isolation —
   * `docs/refactor/15-projects-sprint.md`). A skill everyone should see says `scope: 'global'`,
   * which is what the shipped bundle's universal defaults do.
   */
  projectId?: string;
  /** `global` = available in every project. Absent means project-bound. */
  scope?: ProjectScope;
  createdAt: string;
  updatedAt: string;
}
