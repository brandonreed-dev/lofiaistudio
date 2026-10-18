import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { Task } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Tests for the Kanban board's card routes.
 *
 * The CRUD itself is the shared `createCrudRoutes`, which has its own coverage; what
 * is worth pinning here is the **validator**, because every branch of it is a card
 * the board could not place — a status with no column, an `order` that makes the sort
 * arbitrary — and the fact that these rows live in `tasks` while the Jobs panel's
 * schedules live in `taskSchedules` (they shared a collection until migration 0001).
 */
let createTasksRouter: typeof import('./tasks.js').createTasksRouter;
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  // Point the DB at a throwaway config dir *before* importing (the db module
  // resolves its path at import time and must not read the dev machine's data).
  root = mkdtempSync(join(tmpdir(), 'lofi-board-tasks-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createTasksRouter } = await import('./tasks.js'));
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/tasks', createTasksRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/** Creates a card and returns the stored record. */
async function createTask(body: Record<string, unknown>): Promise<Task> {
  const res = await apiRequest(app).post('/api/tasks').send(body).expect(201);
  return res.body.data as Task;
}

describe('POST /api/tasks', () => {
  it('stores a card, stamping id and timestamps and recording the activity event', async () => {
    const task = await createTask({ name: 'Ship the board', status: 'todo', priority: 'high', order: 0 });

    expect(task.id).toBeTruthy();
    expect(task.createdAt).toBe(task.updatedAt);
    expect(task.name).toBe('Ship the board');

    const activity = repos.activityRepository.list().find((event) => event.entityId === task.id);
    expect(activity?.message).toBe('Ship the board was created.');
  });

  it('keeps its own collection — a schedule is not a card', async () => {
    repos.taskScheduleRepository.add({
      id: 'sched-1',
      name: 'Nightly',
      cron: '0 3 * * *',
      enabled: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    } as never);

    const res = await apiRequest(app).get('/api/tasks').expect(200);
    const ids = (res.body.data as Task[]).map((task) => task.id);

    expect(ids).not.toContain('sched-1');
    expect(repos.taskScheduleRepository.list().map((row) => row.id)).toContain('sched-1');
  });

  it('refuses a card with no title', async () => {
    await apiRequest(app).post('/api/tasks').send({ status: 'todo' }).expect(400);
  });

  it('refuses a status no column can render', async () => {
    const res = await apiRequest(app).post('/api/tasks').send({ name: 'Nowhere', status: 'blocked' }).expect(400);

    expect(res.body.error).toContain('status must be one of');
  });

  it('refuses a priority outside the union', async () => {
    const res = await apiRequest(app).post('/api/tasks').send({ name: 'X', priority: 'whenever' }).expect(400);

    expect(res.body.error).toContain('priority must be one of');
  });

  it('refuses labels that are not strings', async () => {
    const res = await apiRequest(app)
      .post('/api/tasks')
      .send({ name: 'X', labels: ['Bug', 7] })
      .expect(400);

    expect(res.body.error).toBe('labels must be an array of strings');
  });

  it('refuses a negative or non-numeric order', async () => {
    await apiRequest(app).post('/api/tasks').send({ name: 'X', order: -1 }).expect(400);
    await apiRequest(app).post('/api/tasks').send({ name: 'X', order: 'first' }).expect(400);
  });

  it('refuses a due date that is not a calendar day', async () => {
    const res = await apiRequest(app).post('/api/tasks').send({ name: 'X', dueDate: 'Friday' }).expect(400);

    expect(res.body.error).toBe('dueDate must be a YYYY-MM-DD string');
  });

  it('refuses subtasks and comments the drawer could not render', async () => {
    await apiRequest(app)
      .post('/api/tasks')
      .send({ name: 'X', subtasks: [{ id: 's1', title: 'Half', done: 'yes' }] })
      .expect(400);
    await apiRequest(app)
      .post('/api/tasks')
      .send({ name: 'X', comments: [{ id: 'c1', authorName: 'Brandon', kind: 'robot', body: 'hi' }] })
      .expect(400);
  });
});

describe('PUT /api/tasks/:id', () => {
  it('judges a partial patch against the record it would produce', async () => {
    const task = await createTask({ name: 'Patch me', status: 'backlog', priority: 'low', order: 1 });

    // A patch that names no status is fine: the stored one is still valid.
    const moved = await apiRequest(app).put(`/api/tasks/${task.id}`).send({ status: 'review', order: 2 }).expect(200);
    expect(moved.body.data.status).toBe('review');
    expect(moved.body.data.order).toBe(2);

    // …but a patch that would leave an unrenderable status is refused, and the stored
    // row keeps the value it had.
    await apiRequest(app).put(`/api/tasks/${task.id}`).send({ status: 'blocked' }).expect(400);
    const after = repos.taskRepository.list().find((row) => row.id === task.id);
    expect(after?.status).toBe('review');
  });

  it('404s on a card that does not exist', async () => {
    await apiRequest(app).put('/api/tasks/absent').send({ status: 'done' }).expect(404);
  });
});

describe('DELETE /api/tasks/:id', () => {
  it('removes the card, then reports it missing', async () => {
    const task = await createTask({ name: 'Delete me', status: 'done', priority: 'medium', order: 0 });

    await apiRequest(app).delete(`/api/tasks/${task.id}`).expect(200);
    await apiRequest(app).delete(`/api/tasks/${task.id}`).expect(404);
  });
});
