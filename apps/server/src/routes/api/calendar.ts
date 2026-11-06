import { newId } from '@lofiaistudio/shared';
import { Router } from 'express';
import type { CalendarEvent } from '@lofiaistudio/shared';
import {
  CALENDAR_DAY_END_MINUTES,
  crudCreateSchema,
  crudUpdateSchema,
  projectAttributionProblem,
} from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import { calendarEventRepository } from '../../services/repositories/index.js';
import { calendarSyncService } from '../../services/calendar/calendarSyncService.js';

/**
 * Calendar events, and the calendar-sync endpoints.
 *
 * The event CRUD is written out rather than delegated to `createCrudRoutes` for
 * one reason: a write has to be pushed to the provider that owns the event, and
 * the shared helper has no hook between "stored" and "responded". Everything else
 * matches the generic surface — the same zod schemas, the same activity events,
 * the same 404 wording — so the two cannot drift in behaviour, only in what they
 * do *after* the write.
 *
 * Mounted at `/calendarEvents`, so the public paths are `GET/POST
 * /calendarEvents`, `GET/PUT/DELETE /calendarEvents/:id`, plus `GET
 * /calendarEvents/sources`, `POST /calendarEvents/sync` and `POST
 * /calendarEvents/sync/:accountId`.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isMinute(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= CALENDAR_DAY_END_MINUTES;
}

/**
 * Refuse an event the panel could never draw: a malformed date, a non-integer or
 * out-of-range minute, or an end that is not after the start. On update the stored
 * record is merged in, so a partial update is validated against the row it would
 * produce rather than the patch alone.
 */
export function validateEvent(body: Record<string, unknown>, existing?: CalendarEvent): string | undefined {
  const attribution = projectAttributionProblem(body);
  if (attribution) return attribution;

  const date = body.date ?? existing?.date;
  if (date !== undefined && (typeof date !== 'string' || !DATE_PATTERN.test(date))) {
    return 'date must be a YYYY-MM-DD string';
  }

  const start = body.startMinutes ?? existing?.startMinutes;
  const end = body.endMinutes ?? existing?.endMinutes;
  if (start !== undefined && !isMinute(start)) {
    return `startMinutes must be an integer between 0 and ${CALENDAR_DAY_END_MINUTES}`;
  }
  if (end !== undefined && !isMinute(end)) {
    return `endMinutes must be an integer between 0 and ${CALENDAR_DAY_END_MINUTES}`;
  }
  if (typeof start === 'number' && typeof end === 'number' && end <= start) {
    return 'endMinutes must be greater than startMinutes';
  }

  return undefined;
}

export function createCalendarRouter(): Router {
  const router = Router();
  const { respond, fail, now, parseBody, addActivity } = createApiRouteHelpers(router);

  router.get('/', (_req, res) => {
    respond(res, calendarEventRepository.list());
  });

  // ── Calendar sync ────────────────────────────────────────────────────
  // Registered before `/:id` so "sources" and "sync" are never read as an id.

  router.get('/sources', (_req, res) => {
    respond(res, calendarSyncService.listStates());
  });

  router.post('/sync', async (_req, res) => {
    try {
      respond(res, await calendarSyncService.syncAll());
    } catch (error) {
      fail(res, error);
    }
  });

  router.post('/sync/:accountId', async (req, res) => {
    try {
      respond(res, await calendarSyncService.syncAccount(req.params.accountId!));
    } catch (error) {
      fail(res, error, 404);
    }
  });

  // ── Event CRUD ───────────────────────────────────────────────────────

  router.post('/', async (req, res) => {
    const body = parseBody(res, crudCreateSchema('calendarEvents'), req.body);
    if (!body) return;

    const record = body as Record<string, unknown>;
    const problem = validateEvent(record);
    if (problem) return fail(res, problem, 400);

    const stamp = now();
    const event: CalendarEvent = {
      ...(record as unknown as CalendarEvent),
      id: typeof record.id === 'string' && record.id ? record.id : newId(),
      createdAt: (record.createdAt as string | undefined) ?? stamp,
      updatedAt: stamp,
    };
    calendarEventRepository.add(event);
    addActivity({
      type: 'calendarEvents.created',
      title: 'calendarEvent created',
      message: `${event.name} was created.`,
      tone: 'green',
      status: 'success',
      entityType: 'calendarEvents',
      entityId: event.id,
    });
    // Awaited: a create is a deliberate action, and the response carries the
    // provider identity (or the reason the provider refused) straight back.
    respond(res, await calendarSyncService.pushEvent(event), 201);
  });

  router.put('/:id', async (req, res) => {
    const body = parseBody(res, crudUpdateSchema(), req.body);
    if (!body) return;

    const existing = calendarEventRepository.list().find((entry) => entry.id === req.params.id);
    const problem = validateEvent(body as Record<string, unknown>, existing);
    if (problem) return fail(res, problem, 400);

    const updated = calendarEventRepository.update(req.params.id!, {
      ...(body as Partial<CalendarEvent>),
      updatedAt: now(),
    } as Partial<CalendarEvent>);
    if (!updated) return fail(res, `calendarEvents entry not found: ${req.params.id}`, 404);

    addActivity({
      type: 'calendarEvents.updated',
      title: 'calendarEvent updated',
      message: `${updated.name ?? updated.id} was updated.`,
      tone: 'purple',
      status: 'info',
      entityType: 'calendarEvents',
      entityId: updated.id,
    });
    respond(res, await calendarSyncService.pushEvent(updated));
  });

  router.delete('/:id', async (req, res) => {
    const existing = calendarEventRepository.list().find((entry) => entry.id === req.params.id);
    const deleted = calendarEventRepository.remove(req.params.id!);
    if (!deleted) return fail(res, `calendarEvents entry not found: ${req.params.id}`, 404);

    // Push the removal before the local row is gone from the caller's view; the
    // delete is local-first either way.
    if (existing) await calendarSyncService.removeEvent(existing);

    addActivity({
      type: 'calendarEvents.deleted',
      title: 'calendarEvent deleted',
      message: `${req.params.id} was deleted.`,
      tone: 'amber',
      status: 'warning',
      entityType: 'calendarEvents',
      entityId: req.params.id,
    });
    respond(res, true);
  });

  return router;
}
