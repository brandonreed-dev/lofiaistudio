import type { Skill } from '@lofiaistudio/shared';
import {
  isSkillExecutionType,
  isStudioOperation,
  projectAttributionProblem,
  SKILL_EXECUTION_TYPES,
  STUDIO_OPERATION_ORDER,
} from '@lofiaistudio/shared';

/**
 * The rule that decides whether a skill row is writable.
 *
 * It lives in a service rather than in the route because it has three callers: the CRUD route (a
 * create or a patch), the bundle loader (a default file), and — through the loader — the boot path.
 * A rule with three readers cannot live inside one of them; the two validators the Studio executor
 * reuses (`validateTask`, `validateEvent`) are still in their routes and are the follow-up.
 *
 * On update the stored row is merged in per field (`body.x ?? existing?.x`, the idiom every other
 * validator in this codebase uses), so a partial patch is judged against the record it would
 * produce rather than against the patch alone.
 *
 * The execution rules are the point of it: an `http` skill with no endpoint, a `workflow` skill
 * with no `workflowId` and a `studio` skill with no operation are rows that fail on every run — and
 * the panel could only render them as "unavailable" — so they are refused at the write instead.
 */

const METHODS: Array<NonNullable<Skill['method']>> = ['GET', 'POST'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateSkill(body: Record<string, unknown>, existing?: Skill): string | undefined {
  const attribution = projectAttributionProblem(body);
  if (attribution) return attribution;

  const executionType = body.executionType ?? existing?.executionType ?? 'internal';
  if (!isSkillExecutionType(executionType)) {
    return `executionType must be one of: ${SKILL_EXECUTION_TYPES.join(', ')}`;
  }

  const method = body.method ?? existing?.method;
  if (method !== undefined && !METHODS.includes(method as NonNullable<Skill['method']>)) {
    return `method must be one of: ${METHODS.join(', ')}`;
  }

  const category = body.category ?? existing?.category;
  if (category !== undefined && typeof category !== 'string') return 'category must be a string';

  const enabled = body.enabled ?? existing?.enabled;
  if (enabled !== undefined && typeof enabled !== 'boolean') {
    // `"false"` reads as *checked* to a human and as truthy to a check — the failure the agent
    // validator documents for capabilities.
    return 'enabled must be a boolean';
  }

  for (const field of ['configSchema', 'runInputDefaults'] as const) {
    const value = body[field] ?? existing?.[field];
    if (value !== undefined && value !== null && !isRecord(value)) return `${field} must be an object`;
  }

  const endpoint = body.endpoint ?? existing?.endpoint;
  if (endpoint !== undefined && endpoint !== null && typeof endpoint !== 'string') {
    return 'endpoint must be a string';
  }
  if (executionType === 'http' && (typeof endpoint !== 'string' || endpoint.trim() === '')) {
    return 'an http skill needs an endpoint';
  }

  const workflowId = body.workflowId ?? existing?.workflowId;
  if (workflowId !== undefined && workflowId !== null && typeof workflowId !== 'string') {
    return 'workflowId must be a string';
  }
  if (executionType === 'workflow' && (typeof workflowId !== 'string' || workflowId.trim() === '')) {
    return 'a workflow skill needs a workflowId';
  }

  /**
   * A `studio` skill needs an operation this build can run.
   *
   * Refused at the write for the same reason the two rules above exist: a studio skill with no
   * operation is a row whose every run fails. The list is the shared table's, so a kind cannot be
   * selectable in the panel and then rejected here.
   */
  const operation = body.operation ?? existing?.operation;
  if (operation !== undefined && operation !== null && typeof operation !== 'string') {
    return 'operation must be a string';
  }
  if (executionType === 'studio' && !isStudioOperation(operation)) {
    return `a studio skill needs an operation (one of: ${STUDIO_OPERATION_ORDER.join(', ')})`;
  }

  return undefined;
}
