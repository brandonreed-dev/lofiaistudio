import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn() }));

vi.mock('../../services/repositories/index.js', () => ({
  activityRepository: { add },
  collectionRepository: () => ({ list: () => [], add: vi.fn(), update: vi.fn(), remove: vi.fn() }),
}));

const { createApiRouteHelpers } = await import('./context.js');

beforeEach(() => {
  add.mockClear();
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
