import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import type { Task } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The job-event seam, spied rather than installed.
 *
 * `emitJobEvent` is a no-op with no dispatcher, so the *rules* — which writes count as an assignment
 * — are what this file pins. That an event actually reaches a job is proven end to end in
 * `services/jobs/jobEventWiring.test.ts`.
 */
const emitJobEvent = vi.hoisted(() => vi.fn(async () => [] as string[]));

vi.mock('../../services/jobs/jobEvents.js', () => ({ emitJobEvent }));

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

  it('refuses a project attribution the scope filter could not read', async () => {
    // A non-string id or a scope outside `'global' | 'project'` would isolate the card in Internal
    // with no visible cause, so the write is refused rather than stored.
    const badScope = await apiRequest(app).post('/api/tasks').send({ name: 'X', scope: 'everywhere' }).expect(400);
    expect(badScope.body.error).toContain("scope must be 'global' or 'project'");

    const badId = await apiRequest(app).post('/api/tasks').send({ name: 'X', projectId: 7 }).expect(400);
    expect(badId.body.error).toContain('projectId must be a string');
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

describe('the task.assigned job event', () => {
  beforeAll(() => {
    // The event is "assigned to an **agent**", so the assignee has to resolve as one.
    repos.agentRepository.add({ id: 'agent-1', name: 'JAYNE' } as never);
  });

  beforeEach(() => {
    emitJobEvent.mockClear();
  });

  it('emits when a card is assigned to an agent', async () => {
    const task = await createTask({ name: 'Render the hero shot', status: 'todo', priority: 'high', order: 0 });

    await apiRequest(app).put(`/api/tasks/${task.id}`).send({ assigneeId: 'agent-1' }).expect(200);

    expect(emitJobEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'task.assigned',
        payload: expect.objectContaining({
          taskId: task.id,
          taskName: 'Render the hero shot',
          assigneeId: 'agent-1',
          agentName: 'JAYNE',
          priority: 'high',
        }),
      }),
    );
  });

  it('does not emit when the assignee is unchanged', async () => {
    const task = await createTask({
      name: 'Re-saved',
      status: 'todo',
      priority: 'low',
      order: 0,
      assigneeId: 'agent-1',
    });
    // Creating a card that is already assigned *is* an assignment, so the count starts at one; what
    // must not happen is a second one.
    const afterCreate = emitJobEvent.mock.calls.length;
    expect(afterCreate).toBe(1);

    // Dragging a card to another column is an update like any other, and it is not an assignment —
    // which is the whole reason the hook is told what the row was before the write.
    await apiRequest(app).put(`/api/tasks/${task.id}`).send({ status: 'review' }).expect(200);

    expect(emitJobEvent).toHaveBeenCalledTimes(afterCreate);
  });

  it('does not emit when the assignee is a person', async () => {
    const task = await createTask({ name: 'For a human', status: 'todo', priority: 'low', order: 0 });

    await apiRequest(app).put(`/api/tasks/${task.id}`).send({ assigneeId: 'user-1' }).expect(200);

    expect(emitJobEvent).not.toHaveBeenCalled();
  });

  it('does not emit on delete, however the card was assigned', async () => {
    const task = await createTask({
      name: 'Doomed',
      status: 'todo',
      priority: 'low',
      order: 0,
      assigneeId: 'agent-1',
    });
    const afterCreate = emitJobEvent.mock.calls.length;

    await apiRequest(app).delete(`/api/tasks/${task.id}`).expect(200);

    // Deleting a card is not assigning it, whatever it was assigned to when it went.
    expect(emitJobEvent).toHaveBeenCalledTimes(afterCreate);
  });

  it('names the previous assignee when one is replaced', async () => {
    const task = await createTask({
      name: 'Reassigned',
      status: 'todo',
      priority: 'low',
      order: 0,
      assigneeId: 'user-1',
    });

    await apiRequest(app).put(`/api/tasks/${task.id}`).send({ assigneeId: 'agent-1' }).expect(200);

    expect(emitJobEvent).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ previousAssigneeId: 'user-1' }) }),
    );
  });
});
