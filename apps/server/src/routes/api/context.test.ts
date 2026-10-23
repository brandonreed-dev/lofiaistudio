import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '../../test-utils/transportAuth.js';

const { add, rows } = vi.hoisted(() => ({ add: vi.fn(), rows: [] as Array<Record<string, unknown>> }));

vi.mock('../../services/repositories/index.js', () => ({
  activityRepository: { add },
  /**
   * A store that behaves, rather than a stub that returns `undefined`.
   *
   * The write hook is told what the row *was* and what it *is*, so a mock that answers every read
   * with nothing could not tell the two apart — and would make the hook look correct while it was
   * not.
   */
  collectionRepository: () => ({
    list: () => rows,
    add: (entity: Record<string, unknown>) => {
      rows.push(entity);
      return entity;
    },
    update: (id: string, patch: Record<string, unknown>) => {
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) return undefined;
      rows[index] = { ...rows[index], ...patch };
      return rows[index];
    },
    remove: (id: string) => {
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    },
  }),
}));

const { createApiRouteHelpers } = await import('./context.js');

beforeEach(() => {
  add.mockClear();
  rows.length = 0;
});

/**
 * `addActivity` used to rebuild the event from an eight-field allow-list, which
 * silently dropped `cost`, `projectId`, `environment`, `attributes` and every
 * field added for the Activity panel's telemetry. These tests pin the whole
 * record, because a dropped field does not fail loudly — it shows as `—` or
 * `$0.00` in the panel.
 */
describe('addActivity', () => {
  it('persists every declared field and stamps only id/createdAt', () => {
    const { addActivity } = createApiRouteHelpers(express.Router());

    const event = addActivity({
      type: 'runtime.text.completed',
      title: 'Text generation completed',
      message: 'ollama completed a prompt with gemma4:e4b.',
      tone: 'green',
      status: 'success',
      durationMs: 840,
      modelId: 'gemma4:e4b',
      runtime: 'ollama',
      tokens: { prompt: 12, completion: 34, total: 46 },
      trigger: 'manual',
      entityType: 'runtime',
      entityId: 'ollama',
      projectId: 'p1',
      environment: 'local',
      cost: { amount: 0.002, currency: 'USD' },
      attributes: { attempt: 1 },
    });

    expect(event.id).toBeTruthy();
    expect(event.createdAt).toBeTruthy();
    expect(add).toHaveBeenCalledWith(event);
    expect(event).toMatchObject({
      type: 'runtime.text.completed',
      status: 'success',
      durationMs: 840,
      modelId: 'gemma4:e4b',
      runtime: 'ollama',
      tokens: { prompt: 12, completion: 34, total: 46 },
      trigger: 'manual',
      projectId: 'p1',
      environment: 'local',
      cost: { amount: 0.002, currency: 'USD' },
      attributes: { attempt: 1 },
    });
  });

  it('keeps an id and timestamp a caller supplies', () => {
    const { addActivity } = createApiRouteHelpers(express.Router());

    const event = addActivity({
      id: 'fixed-id',
      createdAt: '2026-01-01T00:00:00.000Z',
      type: 'system.seeded',
      title: 'Seeded',
      message: 'Fixture.',
      tone: 'neutral',
      status: 'info',
    });

    expect(event.id).toBe('fixed-id');
    expect(event.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(add).toHaveBeenCalledWith(event);
  });
});

/**
 * The write hook.
 *
 * `createCrudRoutes` is used by ten routers, so this is the one place the contract is pinned: which
 * write reports what, that an update carries the row it replaced, and that a hook which throws
 * cannot turn a successful save into a 500 — the row is already stored by the time it runs.
 */
describe('createCrudRoutes onAfterWrite', () => {
  /** A throwaway collection, so the hook can be observed through the real routes. */
  function appWith(hook: (change: unknown) => void) {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    const { createCrudRoutes } = createApiRouteHelpers(router);
    createCrudRoutes('/things', 'things' as never, undefined, hook as never);
    // Mounted at `/api`, because `createCrudRoutes` registers the collection path itself.
    app.use('/api', router);
    return app;
  }

  it('reports a create with the stored row', async () => {
    const hook = vi.fn();

    const res = await apiRequest(appWith(hook)).post('/api/things').send({ name: 'A thing' }).expect(201);

    expect(hook).toHaveBeenCalledWith({ action: 'created', entity: expect.objectContaining({ name: 'A thing' }) });
    expect(rows[0]?.id).toBe(res.body.data.id);
  });

  it('reports an update with the row it replaced', async () => {
    const hook = vi.fn();
    const app = appWith(hook);
    const created = await apiRequest(app).post('/api/things').send({ name: 'Before', status: 'todo' }).expect(201);
    hook.mockClear();

    await apiRequest(app).put(`/api/things/${created.body.data.id}`).send({ status: 'done' }).expect(200);

    // `previous` is the whole reason the hook exists: "assigned" is a transition, and a hook that
    // only saw the after-value would fire again on every re-save.
    expect(hook).toHaveBeenCalledWith({
      action: 'updated',
      entity: expect.objectContaining({ status: 'done' }),
      previous: expect.objectContaining({ status: 'todo', name: 'Before' }),
    });
  });

  it('reports a delete with the row it removed, not with `true`', async () => {
    const hook = vi.fn();
    const app = appWith(hook);
    const created = await apiRequest(app).post('/api/things').send({ name: 'Doomed' }).expect(201);
    hook.mockClear();

    await apiRequest(app).delete(`/api/things/${created.body.data.id}`).expect(200);

    expect(hook).toHaveBeenCalledWith({ action: 'deleted', entity: expect.objectContaining({ name: 'Doomed' }) });
  });

  it('keeps a write that succeeded when the hook throws', async () => {
    const app = appWith(() => {
      throw new Error('hook exploded');
    });

    const res = await apiRequest(app).post('/api/things').send({ name: 'Still saved' }).expect(201);

    expect(res.body.data.name).toBe('Still saved');
    expect(rows).toHaveLength(1);
  });

  it('does not report a write that never happened', async () => {
    const hook = vi.fn();

    await apiRequest(appWith(hook)).put('/api/things/absent').send({ name: 'Nope' }).expect(404);
    await apiRequest(appWith(hook)).delete('/api/things/absent').expect(404);

    expect(hook).not.toHaveBeenCalled();
  });
});
