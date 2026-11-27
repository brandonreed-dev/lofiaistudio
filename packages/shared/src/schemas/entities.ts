import { z } from 'zod';

/**
 * Body schemas for the generic CRUD routes (`createCrudRoutes`).
 * Before this, `createCrudRoutes` did `{ ...req.body, id, createdAt, updatedAt }
 * as T` with no check at all — a POST with an array body, or a non-string `id`,
 * was stored as-is, and its activity message printed "undefined was created"
 * because `entity.name` was missing.
 *
 * `name` is **required on create** for the collections the UI always names: the
 * quick-create drawer's payload builder sets `name` for every agent, workflow,
 * skill, task, project and integration, and the users suite posts one too. For
 * `webhooks` it stays optional because no client in this repo is known to send
 * one; a required field would reject a payload the app accepts today.
 *
 * All schemas are loose: unknown keys are preserved (see `common.ts`).
 */

export type CrudCollection =
  | 'agents'
  | 'workflows'
  | 'skills'
  | 'tasks'
  | 'taskSchedules'
  | 'calendarEvents'
  /**
   * Posts the Socials panel publishes or queues. A post's `name` is its title, so the
   * create payload always carries one.
   */
  | 'socialPosts'
  | 'projects'
  | 'integrations'
  | 'webhooks'
  | 'users'
  | 'roles'
  /** Configured stdio MCP servers. */
  | 'mcpServers';

/** Collections whose create payload is known to carry a name. */
const NAMED_ON_CREATE: ReadonlySet<CrudCollection> = new Set<CrudCollection>([
  'agents',
  'workflows',
  'skills',
  // A board card's `name` is its title, so the create payload always carries one.
  'tasks',
  // A schedule's `name` is what the Jobs panel lists it as.
  'taskSchedules',
  // A calendar event's `name` is its title, so the create payload always carries one.
  'calendarEvents',
  // A post's `name` is its title, so the create payload always carries one.
  'socialPosts',
  'projects',
  'integrations',
  'users',
  // A role's `name` is the role union member (`owner`, `admin`, …) — always set.
  'roles',
  // An MCP server's `name` is the label the panel lists it under.
  'mcpServers',
]);

/** Create body: `id` optional (the server generates one), `name` required where known. */
export function crudCreateSchema(collection: CrudCollection) {
  return z.looseObject({
    id: z.string().min(1).optional(),
    name: NAMED_ON_CREATE.has(collection) ? z.string().min(1) : z.string().min(1).optional(),
  });
}

/**
 * Update body: everything optional (updates are partial), but a provided `id` or
 * `name` must still be the right shape.
 */
export function crudUpdateSchema() {
  return z.looseObject({
    id: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
  });
}
