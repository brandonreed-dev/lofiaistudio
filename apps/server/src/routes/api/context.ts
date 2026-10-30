import type { Request, Response, Router } from 'express';
import type {
  ActivityEvent,
  Agent,
  ApiResponse,
  CalendarEvent,
  CrudCollection,
  Integration,
  Model,
  Project,
  RoleDefinition,
  RuntimeType,
  Skill,
  Task,
  TaskSchedule,
  User,
  Webhook,
  Workflow,
  WorkflowRun,
} from '@lofiaistudio/shared';
import { crudCreateSchema, crudUpdateSchema, defined, formatIssues } from '@lofiaistudio/shared';
import type { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import type { AdapterRegistry } from '../../adapters/index.js';
import type { TtsAdapter, VideoAdapter } from '../../adapters/base.js';
import type { ResolvedModel } from './modelResolver.js';
import type { CloudAdapterRegistry } from '../../adapters/cloud/index.js';
import { activityRepository, collectionRepository } from '../../services/repositories/index.js';
import { createLogger } from '../../services/logger.js';

const log = createLogger('api');

export type CrudEntity =
  | Agent
  | Workflow
  | Skill
  | Task
  | TaskSchedule
  | CalendarEvent
  | Project
  | Integration
  | Webhook
  | User
  | RoleDefinition;

export interface ApiRouterContext {
  router: Router;
  adapterRegistry: AdapterRegistry;
  /** Cloud adapters built from stored (encrypted) API keys; only used when a request explicitly opts into a provider. */
  cloudAdapterRegistry: CloudAdapterRegistry;
  now: () => string;
  respond: <T>(res: Response, data: T, status?: number) => Response;
  fail: (res: Response, error: unknown, status?: number) => Response;
  addActivity: (
    event: Omit<ActivityEvent, 'id' | 'createdAt'> & Partial<Pick<ActivityEvent, 'id' | 'createdAt'>>,
  ) => ActivityEvent;
  /**
   * Validate a request body against a schema. On failure it writes a 400 with a
   * readable list of issues and returns `undefined`, so callers read:
   *
   *   const body = parseBody(res, ChatRequestSchema, req.body);
   *   if (!body) return;
   */
  parseBody: <S extends z.ZodType>(res: Response, schema: S, body: unknown) => z.output<S> | undefined;
  createCrudRoutes: (path: string, collection: CrudCollection) => void;
  runWorkflow: (
    workflow: Workflow,
    trigger: WorkflowRun['trigger'],
    input?: Record<string, unknown>,
  ) => Promise<WorkflowRun>;
  getTtsModel: (modelId: string, runtime?: RuntimeType) => Promise<ResolvedModel<TtsAdapter> | undefined>;
  getVideoModel: (
    modelId: string,
    runtime?: RuntimeType,
  ) => Promise<{ adapter: VideoAdapter; model: Model } | undefined>;
}

/**
 * Response envelopes.
 *
 * Standalone functions rather than closures over a router, so middleware — which has
 * no router of its own — writes the same shape as every route. `createApiRouteHelpers`
 * hands the same two functions back to routers.
 */
export function respond<T>(res: Response, data: T, status = 200): Response {
  const response: ApiResponse<T> = { success: true, data };
  return res.status(status).json(response);
}

export function fail(res: Response, error: unknown, status?: number): Response {
  /**
   * The status, in order of authority: what the caller passed, then what the error carries, then 500.
   *
   * The middle case is `StudioRequestError` (see `responses.ts`): a model nothing serves is a **404**
   * and a runtime that is not running a **503**, and both used to arrive here as an anonymous `Error`
   * and leave as a 500 — a client mistake reading as a server fault in the log and in the client. The
   * read is structural rather than `instanceof` so this helper keeps no dependency on the modules that
   * throw; anything carrying a 4xx/5xx `status` is taken at its word.
   */
  const carried = (error as { status?: unknown } | null)?.status;
  const resolved = status ?? (typeof carried === 'number' && carried >= 400 && carried <= 599 ? carried : 500);
  const response: ApiResponse<null> = {
    success: false,
    error: error instanceof Error ? error.message : String(error),
  };
  return res.status(resolved).json(response);
}

/**
 * What to call a row in an activity message.
 *
 * `name` is validated on create for the collections that have one, and the id is
 * the fallback so a message never reads "undefined was created". Typed loosely on
 * purpose: the union's members all declare `name` today, but the *wire* schema
 * still lets a webhook omit it, so the fallback has to stay reachable.
 */
function entityLabel(entity: { name?: string; id: string }): string {
  return entity.name ?? entity.id;
}

export function createApiRouteHelpers(router: Router) {
  const now = () => new Date().toISOString();

  /**
   * Validate a request body. Writes a 400 listing the offending fields and
   * returns `undefined` when it does not match, so a caller can bail with
   * `if (!body) return;` instead of trusting a cast.
   */
  const parseBody = <S extends z.ZodType>(res: Response, schema: S, body: unknown): z.output<S> | undefined => {
    const parsed = schema.safeParse(body);
    if (parsed.success) return parsed.data;
    fail(res, `Invalid request body — ${formatIssues(parsed.error)}`, 400);
    return undefined;
  };

  const addActivity = (
    event: Omit<ActivityEvent, 'id' | 'createdAt'> & Partial<Pick<ActivityEvent, 'id' | 'createdAt'>>,
  ): ActivityEvent => {
    // Spread the whole event, not a hand-picked subset: the previous allow-list
    // silently dropped `cost`, `projectId`, `environment` and `attributes`, which
    // is why the Activity panel's cost figure could never leave $0.00 and its
    // project/environment filters could never match. `ActivityEvent` is the guard
    // for what may be stored; `id`/`createdAt` are the only fields we stamp.
    const activity: ActivityEvent = {
      ...event,
      id: event.id ?? uuidv4(),
      createdAt: event.createdAt ?? now(),
    };
    activityRepository.add(activity);
    return activity;
  };

  /**
   * Extra per-collection check on create/update bodies. Returns a message to reject the
   * request with a 400, or `undefined` to accept. For fields the generic schema cannot
   * judge — a cron expression is just a string to zod, but not to the scheduler.
   *
   * On update the *existing* record is passed too, so a partial update can be validated
   * against the result it would produce rather than the body alone.
   */
  type CrudValidator<T> = (body: Record<string, unknown>, existing?: T) => string | undefined;

  /**
   * What a write hook is told: which write happened, the record as stored, and the record as it was.
   *
   * `previous` is absent on a create and present on an update, which is what lets a hook react to a
   * *change* rather than to a state — "a task was assigned" is a transition, and a hook that cannot
   * see the before-value would fire again on every re-save.
   */
  type CrudWrite<T> = {
    action: 'created' | 'updated' | 'deleted';
    entity: T;
    previous?: T;
  };

  type CrudWriteHook<T> = (change: CrudWrite<T>) => void;

  /**
   * Refuse a write the generic schema cannot judge.
   *
   * `next` is the row **as it would be stored** (the patch merged over the existing
   * record, or the prepared create body), so a rule reads the result rather than the
   * patch — "would this leave the studio with no active owner" is not answerable from a
   * partial body. `previous` is the row as it was, absent on a create.
   *
   * The request is passed because the actor matters: "you cannot remove your own
   * account" is a rule about *who* is writing, not about the row.
   */
  type CrudGuard<T> = (req: Request, action: CrudWrite<T>['action'], next: T, previous?: T) => string | undefined;

  /**
   * Stamp server-derived fields on a create body, before validation.
   *
   * A create body is otherwise taken verbatim, which is right for a user-supplied field
   * and wrong for one the *server* owns: an invitation's expiry comes from the security
   * policy, not from the caller, and the caller must not be able to set it.
   */
  type CrudPrepare = (record: Record<string, unknown>, req: Request) => Record<string, unknown>;

  type CrudExtras<T> = { guard?: CrudGuard<T>; prepare?: CrudPrepare };

  const createCrudRoutes = <T extends CrudEntity>(
    path: string,
    collection: CrudCollection,
    validate?: CrudValidator<T>,
    /**
     * React to a write, after it is stored.
     *
     * The one seam that can see *before and after*, which is what a transition needs and what an
     * `addActivity`-style call cannot provide. The Board's `task.assigned` is the first user.
     */
    onAfterWrite?: CrudWriteHook<T>,
    /** Optional guard + create-time prepare (see {@link CrudGuard} / {@link CrudPrepare}). */
    extras?: CrudExtras<T>,
  ) => {
    /**
     * Tell the write hook, if there is one.
     *
     * Guarded, because a hook is a *reaction* to a write: the row is stored by the time it runs, so a
     * hook that throws must not turn a successful save into a 500.
     */
    const notifyWrite = (change: CrudWrite<T>) => {
      if (!onAfterWrite) return;
      try {
        onAfterWrite(change);
      } catch (error) {
        log.warn(`A ${collection} write hook threw: ${error instanceof Error ? error.message : String(error)}`);
      }
    };

    // Normalize the `:id` suffix so root-mounted routers (path '/') don't
    // produce a double slash (`//:id`), which Express never matches.
    const idPath = path.endsWith('/') ? `${path}:id` : `${path}/:id`;

    const repository = collectionRepository<T>(collection);

    router.get(path, (_req: Request, res: Response) => {
      respond(res, repository.list());
    });

    router.post(path, (req: Request, res: Response) => {
      const body = parseBody(res, crudCreateSchema(collection), req.body);
      if (!body) return;

      const stamp = now();
      const parsed = body as Record<string, unknown>;
      // The server's own fields are stamped before validation, so a rule judges
      // the record that would actually be stored.
      const record = extras?.prepare ? extras.prepare(parsed, req) : parsed;
      const problem = validate?.(record);
      if (problem) return fail(res, problem, 400);

      const entity = {
        ...record,
        id: typeof record.id === 'string' && record.id ? record.id : uuidv4(),
        createdAt: record.createdAt ?? stamp,
        updatedAt: stamp,
      } as T;
      const guardProblem = extras?.guard?.(req, 'created', entity);
      if (guardProblem) return fail(res, guardProblem, 400);
      repository.add(entity);
      addActivity({
        type: `${collection}.created`,
        title: `${collection.slice(0, -1)} created`,
        // `name` is validated on create for the collections that have one; the id
        // is the fallback so a message never reads "undefined was created".
        message: `${entityLabel(entity)} was created.`,
        tone: 'green',
        status: 'success',
        entityType: collection,
        entityId: entity.id,
      });
      notifyWrite({ action: 'created', entity });
      respond(res, entity, 201);
    });

    router.put(idPath, (req: Request, res: Response) => {
      const body = parseBody(res, crudUpdateSchema(), req.body);
      if (!body) return;

      const existing = repository.list().find((entry) => entry.id === req.params.id);
      const problem = validate?.(body as Record<string, unknown>, existing);
      if (problem) return fail(res, problem, 400);

      // The guard judges the row the patch would produce, not the patch itself.
      const next = { ...(existing as object), ...(body as object), updatedAt: now() } as T;
      const guardProblem = extras?.guard?.(req, 'updated', next, existing);
      if (guardProblem) return fail(res, guardProblem, 400);

      const updated = repository.update(req.params.id!, {
        ...body,
        updatedAt: now(),
      } as Partial<T>);
      if (!updated) return fail(res, `${collection} entry not found: ${req.params.id}`, 404);
      addActivity({
        type: `${collection}.updated`,
        title: `${collection.slice(0, -1)} updated`,
        message: `${entityLabel(updated)} was updated.`,
        tone: 'purple',
        status: 'info',
        entityType: collection,
        entityId: updated.id,
      });
      // `previous` is the row as it was, which is the only way a hook can tell a change from a state.
      notifyWrite({
        action: 'updated',
        entity: updated,
        ...(existing ? { previous: existing } : {}),
      });
      respond(res, updated);
    });

    router.delete(idPath, (req: Request, res: Response) => {
      // Read before removing, because `remove` answers with a boolean and a delete hook is far more
      // useful with the row it removed than with `true`.
      const removed = repository.list().find((entry) => entry.id === req.params.id);
      if (removed) {
        const guardProblem = extras?.guard?.(req, 'deleted', removed);
        if (guardProblem) return fail(res, guardProblem, 400);
      }
      const deleted = repository.remove(req.params.id!);
      if (!deleted) return fail(res, `${collection} entry not found: ${req.params.id}`, 404);
      addActivity({
        type: `${collection}.deleted`,
        title: `${collection.slice(0, -1)} deleted`,
        message: `${req.params.id} was deleted.`,
        tone: 'amber',
        status: 'warning',
        entityType: collection,
        ...defined('entityId', req.params.id),
      });
      notifyWrite({
        action: 'deleted',
        entity: removed ?? ({ id: req.params.id } as T),
      });
      respond(res, true);
    });
  };

  return { now, respond, fail, parseBody, addActivity, createCrudRoutes };
}
