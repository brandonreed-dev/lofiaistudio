import { describe, expect, it } from 'vitest';
import type { Agent, AgentRun } from '@lofiaistudio/shared';
import {
  agentCounts,
  filterAgents,
  formatRunDuration,
  runStats,
  sortAgents,
  windowDayKeys,
  workingAgents,
} from './agentHelpers';

/**
 * The panel's honesty rules, as tests.
 *
 * The interesting assertions are the ones that pin *absence*: a run that reported no
 * duration must not drag an average down, and a cancelled run must not improve a
 * success rate.
 */

const NOW = new Date('2026-06-10T12:00:00.000Z');
const DAY_KEYS = windowDayKeys(NOW, 7);

export function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'JAYNE',
    role: 'Spokesperson',
    model: 'gemma4:e4b',
    systemPrompt: 'You are JAYNE.',
    status: 'active',
    project: 'Internal',
    avatar: 'J',
    colorA: '#0ea5e9',
    colorB: '#6366f1',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: false,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: false,
      projectWrite: false,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-06-09T00:00:00.000Z',
    ...overrides,
  };
}

export function run(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'run-1',
    agentId: 'a1',
    label: 'Summarise the inbox',
    trigger: 'manual',
    status: 'completed',
    modelId: 'gemma4:e4b',
    startedAt: '2026-06-10T10:00:00.000Z',
    ...overrides,
  };
}

describe('agentCounts', () => {
  it('counts each stored status separately, with active and busy apart', () => {
    const counts = agentCounts([
      agent({ id: '1', status: 'active' }),
      agent({ id: '2', status: 'busy' }),
      agent({ id: '3', status: 'busy' }),
      agent({ id: '4', status: 'idle' }),
      agent({ id: '5', status: 'disabled' }),
    ]);

    expect(counts).toEqual({ all: 5, active: 1, busy: 2, idle: 1, disabled: 1 });
  });

  it('counts a row with an unknown status in the total but in no tab', () => {
    // A partial row must not write a `NaN` count for a status that does not exist.
    const counts = agentCounts([
      agent({ id: '1', status: 'active' }),
      { ...agent({ id: '2' }), status: undefined as unknown as Agent['status'] },
    ]);

    expect(counts).toEqual({ all: 2, active: 1, busy: 0, idle: 0, disabled: 0 });
  });
});

describe('filterAgents', () => {
  const prefs = {
    isStarred: (id: string) => id === 'starred',
    getTags: (id: string) => (id === 'tagged' ? ['research'] : []),
  };
  const filters = { status: 'all' as const, search: '', sort: 'name' as const, starredOnly: false };

  it('filters by status, stars and search together', () => {
    const roster = [
      agent({ id: 'a', name: 'Alpha', status: 'idle', project: 'Internal' }),
      agent({ id: 'starred', name: 'Beta', status: 'active', project: 'Clips' }),
      agent({ id: 'tagged', name: 'Gamma', status: 'active', project: 'Clips', model: 'qwen3:4b' }),
    ];

    expect(filterAgents(roster, { ...filters, status: 'active' }, prefs).map((a) => a.id)).toEqual([
      'starred',
      'tagged',
    ]);
    // The project is the Studio-wide scope now (`projectScopeStore`), applied by the panel before
    // this runs — so a roster spanning two projects is not narrowed here.
    expect(filterAgents(roster, filters, prefs)).toHaveLength(3);
    expect(filterAgents(roster, { ...filters, starredOnly: true }, prefs).map((a) => a.id)).toEqual(['starred']);
    // Search covers the model and the tags, not just the name.
    expect(filterAgents(roster, { ...filters, search: 'qwen' }, prefs).map((a) => a.id)).toEqual(['tagged']);
    expect(filterAgents(roster, { ...filters, search: 'research' }, prefs).map((a) => a.id)).toEqual(['tagged']);
  });

  it('does not throw when a row is missing the fields search reads', () => {
    // Regression class: the panel reads fields the type promises and a partial row
    // may not carry, so every read has to tolerate an absent value.
    const partial = { id: 'partial', name: undefined, role: undefined, model: undefined, systemPrompt: undefined };

    expect(filterAgents([partial as unknown as Agent], { ...filters, search: 'anything' }, prefs)).toEqual([]);
  });
});

describe('sortAgents', () => {
  it('sorts by name, model and status', () => {
    const roster = [
      agent({ id: 'b', name: 'Zeta', model: 'a-model', status: 'idle' }),
      agent({ id: 'a', name: 'Alpha', model: 'z-model', status: 'active' }),
    ];

    expect(sortAgents(roster, 'name').map((a) => a.id)).toEqual(['a', 'b']);
    expect(sortAgents(roster, 'model').map((a) => a.id)).toEqual(['b', 'a']);
    expect(sortAgents(roster, 'status').map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('orders "recently active" by the newest run, falling back to updatedAt', () => {
    const roster = [
      agent({ id: 'never', updatedAt: '2026-06-01T00:00:00.000Z' }),
      agent({ id: 'ran', updatedAt: '2026-01-01T00:00:00.000Z', lastRunAt: '2026-06-09T00:00:00.000Z' }),
      agent({ id: 'configured', updatedAt: '2026-06-08T00:00:00.000Z' }),
    ];

    expect(sortAgents(roster, 'recent').map((a) => a.id)).toEqual(['ran', 'configured', 'never']);
  });

  it('sorts rows with no timestamps at all instead of throwing', () => {
    const roster = [{ id: 'bare', name: 'Bare' }, agent({ id: 'stamped', name: 'Stamped' })] as unknown as Agent[];

    expect(() => sortAgents(roster, 'recent')).not.toThrow();
    expect(sortAgents(roster, 'recent')[0]?.id).toBe('stamped');
  });
});

describe('runStats', () => {
  it('excludes cancellations from the rate but counts them in the total', () => {
    const stats = runStats(
      [
        run({ id: '1', status: 'completed', durationMs: 1000 }),
        run({ id: '2', status: 'failed', durationMs: 3000 }),
        run({ id: '3', status: 'cancelled' }),
      ],
      DAY_KEYS,
    );

    expect(stats.runs).toBe(3);
    expect(stats.completed).toBe(1);
    expect(stats.failed).toBe(1);
    expect(stats.cancelled).toBe(1);
    // 1 of the 2 finished runs succeeded; the cancelled one neither helps nor hurts.
    expect(stats.successRate).toBe(50);
  });

  it('averages only the runs that measured a duration, and says how many did', () => {
    const stats = runStats([run({ id: '1', durationMs: 2000 }), run({ id: '2' })], DAY_KEYS);

    expect(stats.measuredDurations).toBe(1);
    expect(stats.avgDurationMs).toBe(2000);
  });

  it('reports no rate and no average when nothing measured them', () => {
    const stats = runStats([run({ id: '1', status: 'running' })], DAY_KEYS);

    expect(stats.successRate).toBeNull();
    expect(stats.avgDurationMs).toBeNull();
    expect(stats.tokens).toBe(0);
    expect(stats.tokensMeasured).toBe(0);
  });

  it('sums reported completion tokens only, and keeps the newest run', () => {
    const stats = runStats(
      [
        run({ id: 'older', startedAt: '2026-06-09T10:00:00.000Z', tokens: { completion: 10 } }),
        run({ id: 'newer', startedAt: '2026-06-10T10:00:00.000Z', status: 'failed', tokens: { prompt: 5 } }),
      ],
      DAY_KEYS,
    );

    // A prompt-only report is not a completion count, so it adds nothing.
    expect(stats.tokens).toBe(10);
    expect(stats.tokensMeasured).toBe(1);
    expect(stats.lastRunStatus).toBe('failed');
  });

  it('buckets the series by local day, oldest first', () => {
    // Built from the day keys rather than from UTC instants, so the expectation holds
    // in every timezone (a fixed `…Z` timestamp lands on a different local day).
    const today = DAY_KEYS.at(-1)!;
    const yesterday = DAY_KEYS.at(-2)!;
    const stats = runStats(
      [
        run({ id: 'today', startedAt: new Date(`${today}T09:00:00`).toISOString() }),
        run({ id: 'yesterday', startedAt: new Date(`${yesterday}T09:00:00`).toISOString() }),
        run({ id: 'yesterday-2', startedAt: new Date(`${yesterday}T18:00:00`).toISOString() }),
      ],
      DAY_KEYS,
    );

    expect(stats.series).toHaveLength(7);
    expect(stats.series.at(-1)).toBe(1);
    expect(stats.series.at(-2)).toBe(2);
  });
});

describe('workingAgents', () => {
  it('lists open runs with their round count, and nothing for a run without one', () => {
    const working = workingAgents(
      [
        run({ id: 'open', status: 'running', rounds: 3, startedAt: '2026-06-10T11:00:00.000Z' }),
        run({ id: 'done', status: 'completed' }),
      ],
      [agent({ id: 'a1', name: 'JAYNE' })],
    );

    expect(working).toHaveLength(1);
    expect(working[0]).toMatchObject({ runId: 'open', name: 'JAYNE', rounds: 3 });
  });
});

describe('formatRunDuration', () => {
  it('formats milliseconds, seconds and minutes', () => {
    expect(formatRunDuration(240)).toBe('240ms');
    expect(formatRunDuration(1200)).toBe('1.2s');
    expect(formatRunDuration(12_000)).toBe('12s');
    expect(formatRunDuration(252_000)).toBe('4m 12s');
  });
});
