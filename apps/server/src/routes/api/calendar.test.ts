import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { CalendarEvent } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the calendar-event routes.
 *
 * `calendarEvents` rides the shared `createCrudRoutes`, so the interesting part
 * is the validator the panel depends on: the generic schema cannot judge times,
 * and an event the panel could never draw (a malformed date, a reversed range)
 * must be refused rather than stored.
 */
let createCalendarRouter: typeof import('./calendar.js').createCalendarRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-calendar-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createCalendarRouter } = await import('./calendar.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/calendarEvents', createCalendarRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** A valid create body, overridable per test. */
function eventBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Team standup',
    date: '2026-10-15',
    startMinutes: 540,
    endMinutes: 570,
    calendarId: 'local',
    ...overrides,
  };
}

async function createEvent(body: Record<string, unknown>): Promise<CalendarEvent> {
  const res = await apiRequest(app).post('/api/calendarEvents').send(body).expect(201);
  expect(res.body.success).toBe(true);
  return res.body.data as CalendarEvent;
}

describe('calendar event CRUD (via the shared createCrudRoutes)', () => {
  it('creates with a generated id and records an activity event', async () => {
    const event = await createEvent(eventBody({ name: 'Deep work' }));

    expect(event.id).toBeTruthy();
    expect(event.name).toBe('Deep work');
    expect(event.createdAt).toBeTruthy();
    expect(event.updatedAt).toBeTruthy();

    const activity = repos.activityRepository.list().filter((entry) => entry.entityId === event.id);
    expect(activity[0]).toMatchObject({
      type: 'calendarEvents.created',
      entityType: 'calendarEvents',
      message: 'Deep work was created.',
    });
  });

  it('keeps a caller-supplied id', async () => {
    expect(await createEvent(eventBody({ id: 'fixed-id', name: 'Fixed' }))).toMatchObject({ id: 'fixed-id' });
  });

  it('lists what is stored', async () => {
    await createEvent(eventBody({ id: 'listed', name: 'Listed' }));

    const res = await apiRequest(app).get('/api/calendarEvents').expect(200);
    expect((res.body.data as CalendarEvent[]).map((entry) => entry.id)).toContain('listed');
  });

  it('updates an event', async () => {
    const event = await createEvent(eventBody({ id: 'to-update', name: 'Before' }));

    const res = await apiRequest(app).put(`/api/calendarEvents/${event.id}`).send({ name: 'After' }).expect(200);

    expect(res.body.data).toMatchObject({ id: 'to-update', name: 'After' });
  });

  it('deletes an event', async () => {
    const event = await createEvent(eventBody({ id: 'to-delete', name: 'Gone' }));

    await apiRequest(app).delete(`/api/calendarEvents/${event.id}`).expect(200);
    await apiRequest(app).delete(`/api/calendarEvents/${event.id}`).expect(404);
  });

  it('404s an update for a missing event', async () => {
    const res = await apiRequest(app).put('/api/calendarEvents/absent').send({ name: 'x' }).expect(404);
    expect(res.body.error).toContain('not found');
  });
});

describe('calendar event validation', () => {
  it('rejects a malformed date', async () => {
    const res = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ date: '15/10/2026' }))
      .expect(400);
    expect(res.body.error).toContain('YYYY-MM-DD');
  });

  it('rejects a non-integer start', async () => {
    const res = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ startMinutes: 540.5 }))
      .expect(400);
    expect(res.body.error).toContain('startMinutes');
  });

  it('rejects a non-numeric and a negative minute', async () => {
    const nonNumeric = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ startMinutes: '540' }))
      .expect(400);
    expect(nonNumeric.body.error).toContain('startMinutes');

    const negative = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ startMinutes: -60 }))
      .expect(400);
    expect(negative.body.error).toContain('startMinutes');
  });

  it('rejects an end beyond the end of the day', async () => {
    const res = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ endMinutes: 1500 }))
      .expect(400);
    expect(res.body.error).toContain('endMinutes');
  });

  it('rejects an end at or before the start', async () => {
    const res = await apiRequest(app)
      .post('/api/calendarEvents')
      .send(eventBody({ startMinutes: 600, endMinutes: 600 }))
      .expect(400);
    expect(res.body.error).toContain('endMinutes must be greater than startMinutes');
  });

  it('validates a partial update against the stored record', async () => {
    // Moving the start past the existing end must be refused even though the
    // patch itself carries no end.
    const event = await createEvent(eventBody({ id: 'range', name: 'Range', startMinutes: 540, endMinutes: 570 }));

    const res = await apiRequest(app).put(`/api/calendarEvents/${event.id}`).send({ startMinutes: 600 }).expect(400);
    expect(res.body.error).toContain('endMinutes must be greater than startMinutes');
  });

  it('accepts a title-only update', async () => {
    const event = await createEvent(eventBody({ id: 'title-only', name: 'Old title' }));

    const res = await apiRequest(app).put(`/api/calendarEvents/${event.id}`).send({ name: 'New title' }).expect(200);
    expect(res.body.data).toMatchObject({ name: 'New title', startMinutes: 540 });
  });
});
