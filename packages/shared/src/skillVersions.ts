import type { Skill } from './types/skills.js';
import type { SkillSnapshot, SkillVersion } from './types/skillVersions.js';
import { defined, type Patch } from './defined.js';

/**
 * The snapshot and restore rules for a skill version.
 *
 * One module, because these functions are one idea: a version is the *whole* editable body
 * of a skill, so publishing copies every editable field and restoring writes every one back
 * — including **clearing** a field the version never had. Splitting them (a snapshot in the
 * route, a restore in the panel) is how a field quietly stops being versioned.
 */

/** Every field a version records. The projection below is derived from this list. */
const SNAPSHOT_FIELDS = [
  'name',
  'category',
  'description',
  'enabled',
  'executionType',
  'operation',
  'endpoint',
  'method',
  'workflowId',
  'configSchema',
  'runInputDefaults',
  'requires',
  'cost',
] as const satisfies ReadonlyArray<keyof SkillSnapshot>;

/**
 * The editable body, projected out of a skill **or** a version.
 *
 * Both satisfy `SkillSnapshot` (a version *is* one plus its bookkeeping), so the same
 * function projects either side of a comparison — which is what makes
 * {@link skillDiffersFromVersion} a field-by-field check rather than a guess.
 *
 * Optional fields are copied only when present, so a version never records an empty string
 * where the skill had no endpoint at all.
 */
export function skillSnapshot(skill: SkillSnapshot): SkillSnapshot {
  return {
    name: skill.name,
    category: skill.category,
    description: skill.description,
    enabled: skill.enabled,
    ...defined('executionType', skill.executionType),
    ...defined('operation', skill.operation),
    ...defined('endpoint', skill.endpoint),
    ...defined('method', skill.method),
    ...defined('workflowId', skill.workflowId),
    ...defined('configSchema', skill.configSchema),
    ...defined('runInputDefaults', skill.runInputDefaults),
    ...defined('requires', skill.requires),
    ...defined('cost', skill.cost),
  };
}

/**
 * The next version number: highest published + 1, starting at 1.
 *
 * `|| 0` guards a row whose number cannot be read, so a corrupt version cannot make the
 * next one `NaN` — a number the panel would then render as `vNaN`.
 */
export function nextSkillVersionNumber(versions: SkillVersion[]): number {
  return versions.reduce((max, version) => Math.max(max, Number(version.versionNumber) || 0), 0) + 1;
}

/** The newest published version, or `undefined` when nothing has been published. */
export function latestSkillVersion(versions: SkillVersion[]): SkillVersion | undefined {
  return versions.reduce<SkillVersion | undefined>(
    (latest, version) => (!latest || version.versionNumber > latest.versionNumber ? version : latest),
    undefined,
  );
}

/**
 * Whether the skill has changed since the version was published.
 *
 * This is what the panel's "edited since" marker reads. A count of changes is not derivable
 * (nothing keeps a base revision to diff against), so the honest answer is a flag — and a
 * flag that is wrong is worse than none, which is why it compares the *projection* on both
 * sides rather than the whole rows.
 */
export function skillDiffersFromVersion(skill: SkillSnapshot, version: SkillVersion): boolean {
  const snapshot = skillSnapshot(skill);
  return SNAPSHOT_FIELDS.some((field) => !sameValue(snapshot[field], version[field]));
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  // The two object-valued fields are compared as JSON. Both sides were built by
  // `skillSnapshot`, so their key order comes from the same list and the compare is
  // meaningful without a general deep-equal.
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * The merge-patch that puts a version back.
 *
 * Every editable field is written, so a field the version never had is **cleared** rather
 * than left at its current value: a restore that kept a newer endpoint would not be a
 * restore. `Patch<Skill>` is the type that can say "explicitly `undefined`", which
 * `Partial<Skill>` cannot under `exactOptionalPropertyTypes`.
 *
 * `source` is deliberately absent: provenance (seeded, imported, materialised from a ComfyUI
 * graph) is how the skill got here, and restoring an older body must not rewrite that.
 */
export function skillRestorePatch(version: SkillVersion): Patch<Skill> {
  return {
    name: version.name,
    category: version.category,
    description: version.description,
    enabled: version.enabled,
    executionType: version.executionType,
    operation: version.operation,
    endpoint: version.endpoint,
    method: version.method,
    workflowId: version.workflowId,
    configSchema: version.configSchema,
    runInputDefaults: version.runInputDefaults,
    requires: version.requires,
    cost: version.cost,
  };
}
