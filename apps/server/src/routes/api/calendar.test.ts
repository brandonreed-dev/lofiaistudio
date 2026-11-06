import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
let syncService: typeof import('../../services/calendar/calendarSyncService.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-calendar-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createCalendarRouter } = await import('./calendar.js'));
  repos = await import('../../services/repositories/index.js');
  syncService = await import('../../services/calendar/calendarSyncService.js');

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

describe('project attribution validation', () => {
  it('refuses an attribution field that is not a string', async () => {
    // The panels filter by these fields, so a number where an id belongs would land in a bucket nobody
    // can select — refused at the door rather than stored and invisible.
    const res = await apiRequest(app)
      .post('/api/calendarEvents')
      .send({ id: 'attr-bad', name: 'Bad', projectId: 42 })
      .expect(400);

    expect(res.body.error).toBe('projectId must be a string');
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

describe('calendar sync routes', () => {
  it('lists one state per account, and none when no account is connected', async () => {
    const res = await apiRequest(app).get('/api/calendarEvents/sources').expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual([]);
  });

  it('syncs every account and answers with the states it wrote', async () => {
    const res = await apiRequest(app).post('/api/calendarEvents/sync').expect(200);

    // No accounts are configured in this suite, so a pass visits nothing and reports
    // nothing — which is the honest answer rather than a fabricated summary.
    expect(res.body.data).toEqual([]);
  });

  it('404s a sync for an account that is not configured', async () => {
    const res = await apiRequest(app).post('/api/calendarEvents/sync/missing-account').expect(404);

    expect(res.body.error).toContain('Email account not found');
  });

  it('reports a whole-pass failure instead of answering with a half result', async () => {
    // `syncAll` swallows a *per-account* failure, so the route's catch is for a failure
    // that takes the pass itself down (a repository read, a provider that throws before
    // the loop). Spied rather than faked: the service has its own suite.
    const spy = vi
      .spyOn(syncService.calendarSyncService, 'syncAll')
      .mockRejectedValueOnce(new Error('provider unreachable'));

    const res = await apiRequest(app).post('/api/calendarEvents/sync').expect(500);

    expect(res.body.error).toBe('provider unreachable');
    spy.mockRestore();
  });

  it('400s a create body the schema refuses before the validator runs', async () => {
    // `name` is required and must be a string for `calendarEvents`; the schema guard is
    // what stops a non-string reaching `validateEvent`.
    const res = await apiRequest(app).post('/api/calendarEvents').send({ name: 42 }).expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toContain('Invalid request body');
  });

  it('400s an update body the schema refuses before the validator runs', async () => {
    const event = await createEvent(eventBody({ id: 'schema-guard', name: 'Guarded' }));

    const res = await apiRequest(app).put(`/api/calendarEvents/${event.id}`).send({ name: 42 }).expect(400);

    expect(res.body.error).toContain('Invalid request body');
  });

  it('falls back to the id in the activity message when a stored row has no name', async () => {
    // A partial row is a valid row (`docs/agents.md`): a row written by an older build or
    // an import can carry no `name`, and the message must not read "undefined was updated".
    // Seeded directly, because the create schema requires a name.
    repos.calendarEventRepository.add({
      id: 'nameless',
      date: '2026-10-15',
      startMinutes: 540,
      endMinutes: 570,
      calendarId: 'local',
      createdAt: '2026-10-15T00:00:00.000Z',
      updatedAt: '2026-10-15T00:00:00.000Z',
    } as CalendarEvent);

    await apiRequest(app).put('/api/calendarEvents/nameless').send({ notes: 'rescheduled' }).expect(200);

    const activity = repos.activityRepository
      .list()
      .filter((entry) => entry.entityId === 'nameless' && entry.type === 'calendarEvents.updated');
    expect(activity.at(-1)?.message).toBe('nameless was updated.');
  });
});
