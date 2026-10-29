/**
 * How a skill runs.
 *
 * The union is a **value** module rather than a member of `types/skills.ts` because the
 * validator, the editor's option list and the executor registry all need it at runtime,
 * and `types/**` is deliberately type-only (see `docs/refactor/09-test-coverage-plan.md`).
 *
 * Four kinds, and only three of them execute:
 *
 * | Kind | Runs |
 * | --- | --- |
 * | `http` | `executeHttpSkillRequest` — a URL template, filled from the run inputs |
 * | `workflow` | the workflow it names, through the one runner |
 * | `studio` | an **operation inside this Studio** (`studioOperations.ts`) |
 * | `internal` | nothing. Recorded as a **skip**, which is neither success nor failure |
 *
 * `internal` is kept rather than retired: rows written before `studio` existed carry it, and a
 * skip is the honest record for a row nothing can execute. What changed is that "an internal
 * operation" is no longer the only way to describe work the Studio does itself — `studio` is.
 */
export type SkillExecutionType = 'internal' | 'http' | 'workflow' | 'studio';

/**
 * Every execution type, in the order the editor offers them.
 *
 * The three executable kinds come first and `internal` last, so a reader picking from the
 * select meets the ones that do something before the one that does not. Read by the editor
 * and by the server's validator, so a type can never be offered and then refused.
 */
export const SKILL_EXECUTION_TYPES: readonly SkillExecutionType[] = ['http', 'workflow', 'studio', 'internal'];

/** True when the value is one of the stored execution types. */
export function isSkillExecutionType(value: unknown): value is SkillExecutionType {
  return typeof value === 'string' && (SKILL_EXECUTION_TYPES as readonly string[]).includes(value);
}

/**
 * The kinds that record work rather than a skip.
 *
 * Used by the panel to answer "will this row do anything?", which is a different question from
 * "is it enabled" — an enabled `internal` skill is still a row nothing runs.
 */
export function executesSkill(executionType: SkillExecutionType | undefined): boolean {
  return executionType === 'http' || executionType === 'workflow' || executionType === 'studio';
}
