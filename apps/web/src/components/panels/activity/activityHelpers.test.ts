import { describe, expect, it } from 'vitest';
import {
  activityKpis,
  activityWindow,
  applyActivityFilters,
  bucketize,
  coverageOf,
  entityTarget,
  eventOutcome,
  facetCounts,
  groupTopErrors,
  latencyBuckets,
  modelCounts,
  parseActivityQuery,
  percentDelta,
  percentile,
  previousWindowEvents,
  sortActivity,
  tokenTotal,
} from './activityHelpers';
import type { ActivityEventLike } from './types';

const NOW = new Date('2026-03-10T15:00:00.000Z');

function event(id: string, overrides: Partial<ActivityEventLike> = {}): ActivityEventLike {
  return {
    id,
    type: 'runtime.text.completed',
    title: `Event ${id}`,
    message: '',
    tone: 'green',
    createdAt: '2026-03-10T14:30:00.000Z',
    ...overrides,
  };
}

const EMPTY_FILTERS = { types: [], statuses: [], models: [], entities: [], projects: [], environments: [] };
const NO_QUERY = { free: '' };

describe('activityWindow', () => {
  it('uses the mock’s bucket counts per range', () => {
    expect(activityWindow('1h', NOW).bucketCount).toBe(12);
    expect(activityWindow('24h', NOW).bucketCount).toBe(24);
    expect(activityWindow('7d', NOW).bucketCount).toBe(28);
    expect(activityWindow('30d', NOW).bucketCount).toBe(30);
  });

  it('anchors the previous window immediately before the current one', () => {
    const window = activityWindow('24h', NOW);
    expect(window.to.getTime()).toBe(NOW.getTime());
    expect(window.previousTo.getTime()).toBe(window.from.getTime());
    expect(window.to.getTime() - window.from.getTime()).toBe(
      window.previousTo.getTime() - window.previousFrom.getTime(),
    );
  });

  it('turns a zoomed bucket into a custom window with at least eight buckets', () => {
    const window = activityWindow('24h', NOW, {
      from: '2026-03-10T10:00:00.000Z',
      to: '2026-03-10T12:00:00.000Z',
    });
    expect(window.custom).toBe(true);
    expect(window.bucketCount).toBe(8);
  });

  it('keeps the previous window equal to a short zoom span', () => {
    const window = activityWindow('24h', NOW, {
      from: '2026-03-10T10:00:00.000Z',
      to: '2026-03-10T10:05:00.000Z',
    });
    expect(window.previousTo.getTime() - window.previousFrom.getTime()).toBe(5 * 60_000);
  });
});

describe('bucketize', () => {
  it('drops events outside the window and clamps the last bucket', () => {
    const window = activityWindow('1h', NOW);
    const buckets = bucketize(
      [
        event('inside', { createdAt: '2026-03-10T14:30:00.000Z' }),
        event('edge', { createdAt: '2026-03-10T15:00:00.000Z' }),
        event('outside', { createdAt: '2026-03-10T13:00:00.000Z' }),
        event('invalid', { createdAt: 'not-a-date' }),
      ],
      window,
    );
    expect(buckets.reduce((sum, bucket) => sum + bucket.events.length, 0)).toBe(2);
    expect(buckets.at(-1)?.events.map((entry) => entry.id)).toContain('edge');
  });
});

describe('previousWindowEvents', () => {
  it('selects only the previous window', () => {
    const window = activityWindow('1h', NOW);
    const events = [
      event('current', { createdAt: '2026-03-10T14:30:00.000Z' }),
      event('previous', { createdAt: '2026-03-10T13:30:00.000Z' }),
      event('older', { createdAt: '2026-03-10T10:00:00.000Z' }),
    ];
    expect(previousWindowEvents(events, window).map((entry) => entry.id)).toEqual(['previous']);
  });
});

describe('parseActivityQuery', () => {
  it('reads the scoped tokens and leaves the rest as free text', () => {
    expect(parseActivityQuery('type:image status:error model:gemma >5s fix this')).toEqual({
      free: 'fix this',
      type: 'image',
      status: 'error',
      modelId: 'gemma',
      minDurationMs: 5000,
    });
  });

  it('keeps an unknown status in the free-text terms instead of matching nothing', () => {
    expect(parseActivityQuery('status:banana')).toEqual({ free: 'status:banana' });
  });

  it('accepts a bare duration and is case-insensitive for the keys', () => {
    expect(parseActivityQuery('TYPE:Runtime >2')).toEqual({ free: '', type: 'runtime', minDurationMs: 2000 });
  });
});

describe('eventOutcome', () => {
  it('does not infer an outcome from tone', () => {
    expect(eventOutcome(event('legacy', { tone: 'green' }))).toBe('unknown');
    // Amber is a successful 3D run, not a warning — the explicit status wins.
    expect(eventOutcome(event('3d', { tone: 'amber', status: 'success' }))).toBe('success');
  });
});

describe('applyActivityFilters', () => {
  const events = [
    event('text', { status: 'success', modelId: 'gemma', entityType: 'runtime' }),
    event('failed', { type: 'workflow.run.failed', status: 'error', entityType: 'workflow', error: 'offline' }),
    event('legacy', { type: 'system.seeded', createdAt: '2026-03-10T14:10:00.000Z' }),
  ];

  it('ANDs the facet, preset and query', () => {
    expect(
      applyActivityFilters(events, { ...EMPTY_FILTERS, statuses: ['error'] }, NO_QUERY, 'all').map((entry) => entry.id),
    ).toEqual(['failed']);
    expect(applyActivityFilters(events, EMPTY_FILTERS, NO_QUERY, 'errors').map((entry) => entry.id)).toEqual([
      'failed',
    ]);
    expect(
      applyActivityFilters(events, EMPTY_FILTERS, parseActivityQuery('offline'), 'all').map((entry) => entry.id),
    ).toEqual(['failed']);
  });

  it('filters legacy rows out of a status facet rather than treating them as success', () => {
    expect(
      applyActivityFilters(events, { ...EMPTY_FILTERS, statuses: ['success'] }, NO_QUERY, 'all').map(
        (entry) => entry.id,
      ),
    ).toEqual(['text']);
  });
});

describe('facetCounts', () => {
  it('counts each facet with its own filter skipped', () => {
    const events = [
      event('a1', { type: 'type.a', status: 'success' }),
      event('a2', { type: 'type.a', status: 'error' }),
      event('b1', { type: 'type.b', status: 'success' }),
    ];
    const facets = facetCounts(events, { ...EMPTY_FILTERS, types: ['type.a'] }, NO_QUERY, 'all');

    // The type facet still offers both types, so the user can widen the filter.
    expect(facets.types.map((option) => [option.value, option.count])).toEqual([
      ['type.a', 2],
      ['type.b', 1],
    ]);
    // The status facet only counts the selected type.
    expect(facets.statuses.map((option) => [option.value, option.count])).toEqual([
      ['success', 1],
      ['error', 1],
    ]);
  });
});

describe('percentile', () => {
  it('is null for an empty list and handles unsorted input', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([300, 100, 200], 0.5)).toBe(200);
    expect(percentile([100, 300], 0.95)).toBe(300);
  });
});

describe('percentDelta', () => {
  it('has no delta without a baseline', () => {
    expect(percentDelta(0, 0)).toBe(0);
    expect(percentDelta(3, 0)).toBeNull();
    expect(percentDelta(3, 2)).toBe(50);
  });
});

describe('activityKpis', () => {
  it('derives every figure from the rows and states coverage', () => {
    const events = [
      event('a', { status: 'success', durationMs: 100, tokens: { completion: 10 }, cost: { amount: 0.5 } }),
      event('b', { status: 'error', durationMs: 300, tokens: { completion: 20 } }),
      event('c', { status: 'success' }),
    ];
    const previous = [event('p', { status: 'success', durationMs: 200 })];
    const kpis = activityKpis(bucketize(events, activityWindow('24h', NOW)), events, previous);
    const byId = Object.fromEntries(kpis.map((kpi) => [kpi.id, kpi]));

    expect(byId.total?.value).toBe('3');
    expect(byId.success?.value).toBe('66.7%');
    expect(byId.success?.detail).toBe('3 of 3 report a status');
    expect(byId.errors?.value).toBe('1');
    expect(byId.duration?.detail).toBe('2 of 3 measured');
    expect(byId.tokens?.value).toBe('30');
    expect(byId.tokens?.detail).toBe('2 of 3 reported tokens');
    expect(byId.cost?.value).toBe('$0.50');
    expect(byId.cost?.detail).toBe('1 of 3 recorded a cost');
  });

  it('shows an em dash when a figure has no measurement', () => {
    const events = [event('legacy')];
    const kpis = activityKpis(bucketize(events, activityWindow('24h', NOW)), events, []);
    const byId = Object.fromEntries(kpis.map((kpi) => [kpi.id, kpi]));

    expect(byId.success?.value).toBe('—');
    expect(byId.duration?.value).toBe('—');
    expect(byId.tokens?.value).toBe('—');
    expect(byId.cost?.value).toBe('—');
  });
});

describe('latencyBuckets', () => {
  it('counts measured durations and omits unmeasured rows', () => {
    const buckets = latencyBuckets([
      event('a', { durationMs: 50 }),
      event('b', { durationMs: 400 }),
      event('c', { durationMs: 2000 }),
      event('d', { durationMs: 15000 }),
      event('none'),
    ]);
    expect(buckets.map((bucket) => bucket.count)).toEqual([1, 1, 0, 1, 0, 1]);
  });
});

describe('groupTopErrors', () => {
  it('groups by structured error, falls back to the message, and tracks the last sighting', () => {
    const groups = groupTopErrors([
      event('a', { status: 'error', error: 'offline', createdAt: '2026-03-10T10:00:00.000Z' }),
      event('b', { status: 'error', error: 'offline', createdAt: '2026-03-10T12:00:00.000Z' }),
      event('c', { status: 'error', message: 'timeout' }),
      event('d', { status: 'success', message: 'not an error' }),
    ]);
    expect(groups[0]).toMatchObject({ message: 'offline', count: 2, lastSeen: '2026-03-10T12:00:00.000Z' });
    expect(groups.map((group) => group.message)).toContain('timeout');
    expect(groups.map((group) => group.message)).not.toContain('not an error');
  });
});

describe('modelCounts', () => {
  it('counts per model and runtime and ignores rows without a model', () => {
    const counts = modelCounts([
      event('a', { modelId: 'gemma', runtime: 'ollama' }),
      event('b', { modelId: 'gemma', runtime: 'ollama' }),
      event('c', { modelId: 'flux', runtime: 'comfyui' }),
      event('d'),
    ]);
    expect(counts).toEqual([
      { modelId: 'gemma', runtime: 'ollama', count: 2 },
      { modelId: 'flux', runtime: 'comfyui', count: 1 },
    ]);
  });
});

describe('sortActivity', () => {
  it('sorts by time and toggles direction', () => {
    const events = [
      event('older', { createdAt: '2026-03-10T10:00:00.000Z' }),
      event('newer', { createdAt: '2026-03-10T12:00:00.000Z' }),
    ];
    expect(sortActivity(events, 'time', -1).map((entry) => entry.id)).toEqual(['newer', 'older']);
    expect(sortActivity(events, 'time', 1).map((entry) => entry.id)).toEqual(['older', 'newer']);
  });

  it('sorts tokens by the reported total', () => {
    const events = [
      event('small', { tokens: { completion: 5 } }),
      event('large', { tokens: { completion: 50 } }),
      event('none'),
    ];
    expect(sortActivity(events, 'tokens', -1).map((entry) => entry.id)).toEqual(['large', 'small', 'none']);
    // An unmeasured row sorts last in either direction rather than reading as zero.
    expect(sortActivity(events, 'tokens', 1).map((entry) => entry.id)).toEqual(['small', 'large', 'none']);
  });
});

describe('coverageOf and tokenTotal', () => {
  it('counts each optional figure separately', () => {
    const coverage = coverageOf([
      event('a', { status: 'success', durationMs: 1, modelId: 'm', tokens: { completion: 3 }, projectId: 'p' }),
      event('b'),
    ]);
    expect(coverage).toEqual({
      total: 2,
      withStatus: 1,
      withDuration: 1,
      withTokens: 1,
      withModel: 1,
      withCost: 0,
      withProject: 1,
      withEnvironment: 0,
    });
    expect(tokenTotal(event('a', { tokens: { total: 9 } }))).toBe(9);
  });
});

describe('entityTarget', () => {
  it('maps an entity type to a real panel, and returns null when nothing owns it', () => {
    expect(entityTarget(event('a', { entityType: 'workflow', type: 'workflow.run.failed' }))).toEqual({
      view: 'workflows',
      label: 'Workflows',
    });
    expect(entityTarget(event('b', { type: 'runtime.text.completed' }))).toEqual({
      view: 'servers',
      label: 'Servers',
    });
    expect(entityTarget(event('c', { type: 'system.seeded' }))).toBeNull();
  });
});
