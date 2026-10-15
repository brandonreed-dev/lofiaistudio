import { Router } from 'express';
import type { CalendarEvent } from '@lofiaistudio/shared';
import { CALENDAR_DAY_END_MINUTES } from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';

/**
 * Calendar-event CRUD.
 *
 * Mounted at `/calendarEvents`, so the public paths are `GET/POST /calendarEvents`
 * and `GET/PUT/DELETE /calendarEvents/:id` — the same generic surface as `tasks`
 * and `projects` (`createCrudRoutes`).
 *
 * The generic schema cannot judge the times (to zod they are just numbers), so a
 * validator rejects an event the panel could never draw: a malformed date, a
 * non-integer or out-of-range minute, or an end that is not after the start. On
 * update the *existing* record is passed in, so a partial update is validated
 * against the row it would produce rather than the patch alone.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isMinute(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= CALENDAR_DAY_END_MINUTES;
}

export function createCalendarRouter(): Router {
  const router = Router();
  const { createCrudRoutes } = createApiRouteHelpers(router);

  createCrudRoutes<CalendarEvent>('/', 'calendarEvents', (body, existing) => {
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
  });

  return router;
}
