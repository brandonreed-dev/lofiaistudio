// ============================================
// Skill Version Types
// ============================================

import type { Skill } from './skills.js';

/**
 * The part of a skill a version records: everything a person can edit, and nothing
 * derived or measured.
 *
 * Expressed as a `Pick` of `Skill` rather than a hand-written copy, so a field added
 * to the skill's editable surface cannot silently go unsnapshotted. That is the
 * failure `WorkflowVersion`'s own comment documents — it once carried a private
 * near-copy of the workflow type, and every reader had to defend against the two
 * drifting.
 *
 * `source` is deliberately **not** part of it: it records how the skill got here
 * (seeded, imported, materialised from a ComfyUI graph, or written by hand), which
 * is provenance rather than something a restore should rewrite.
 */
export type SkillSnapshot = Pick<Skill, 'name' | 'category' | 'description' | 'enabled'> &
  Partial<
    Pick<
      Skill,
      | 'executionType'
      | 'operation'
      | 'endpoint'
      | 'method'
      | 'workflowId'
      | 'configSchema'
      | 'runInputDefaults'
      | 'requires'
      | 'cost'
    >
  >;

/**
 * A published snapshot of a skill.
 *
 * `versionNumber` is the **single** version counter — monotonic per skill, starting
 * at 1 — and the panel's version badge reads it from the versions list rather than
 * from a stored field on `Skill`, so the two cannot disagree. (The mock shows semver
 * strings like `1.3.0`; a second counter beside a monotonic one is exactly the
 * dual-field mistake `WorkflowVersion` was cleaned of.)
 *
 * Publishing is a deliberate act, so this collection is **not** pruned: a version row
 * exists only because somebody asked for one.
 */
export interface SkillVersion extends SkillSnapshot {
  id: string;
  skillId: string;
  /** Monotonic per-skill version, starting at 1. */
  versionNumber: number;
  /** Why this version was published, when the publisher said. */
  note?: string;
  createdAt: string;
}
