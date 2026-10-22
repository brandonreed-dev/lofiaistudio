import { describe, expect, it } from 'vitest';
import type { Agent, Channel, Project, Skill, Task, TaskSchedule, Workflow } from '@lofiaistudio/shared';
import {
  agentAssociations,
  agentKpis,
  associationsFor,
  deleteImpact,
  duplicateAgentPayload,
  scheduledRunsByDay,
  windowDayKeys,
} from './agentHelpers';
import { agent, run } from './agentHelpers.test';

/**
 * The "wired to" lookups and the KPI row.
 *
 * Every field here is a lookup over real rows, so the tests are about which rows
 * *count*: a disabled schedule does not fire, an `agent.ref` node only counts when it
 * names the agent, and a missing collection produces a real zero rather than a blank.
 */

const SOURCES = {
  tasks: [
    { id: 't1', assigneeId: 'a1', status: 'todo' },
    { id: 't2', assigneeId: 'a1', status: 'done' },
    { id: 't3', assigneeId: 'other', status: 'todo' },
  ] as unknown as Task[],
  schedules: [
    { id: 's1', agentId: 'a1', enabled: true, nextRunAt: '2026-06-11T09:00:00.000Z' },
    { id: 's2', agentId: 'a1', enabled: false, nextRunAt: '2026-06-12T09:00:00.000Z' },
  ] as unknown as TaskSchedule[],
  channels: [{ id: 'c1', agentIds: ['a1'] }] as unknown as Channel[],
  workflows: [
    { id: 'w1', nodes: [{ id: 'n1', type: 'agent.ref', config: { agentId: 'a1' } }] },
    { id: 'w2', nodes: [{ id: 'n2', type: 'agent.ref', config: { agentId: 'other' } }] },
    { id: 'w3', nodes: [] },
  ] as unknown as Workflow[],
  projects: [{ id: 'p1', nodes: [{ id: 'n1', type: 'agent.ref', config: { agentId: 'a1' } }] }] as unknown as Project[],
  skills: [
    { id: 'sk1', name: 'inbox.read', category: 'Inbox' },
    { id: 'sk2', name: 'fs.read_file', category: 'Files' },
  ] as unknown as Skill[],
  rooms: [{ agentIds: ['a1', 'a2'] }, { agentIds: ['a2'] }],
};

describe('agentAssociations', () => {
  it('reads the real wiring rather than a stored flag', () => {
    const result = agentAssociations(agent({ skillIds: ['sk1', 'sk2'] }), SOURCES);

    expect(result).toMatchObject({
      cards: 2,
      cardsDone: 1,
      schedules: 2,
      schedulesEnabled: 1,
      channels: 1,
      rooms: 1,
      workflows: 1,
      projects: 1,
      skills: 2,
      attachedWorkflows: 0,
    });
    // The next run comes from the enabled schedule only — the disabled one will not fire.
    expect(result.nextRunAt).toBe('2026-06-11T09:00:00.000Z');
    expect(result.skillCategories).toEqual(['Files', 'Inbox']);
  });

  it('reports real zeros when nothing references the agent', () => {
    const result = agentAssociations(agent({ id: 'lonely' }), SOURCES);

    expect(result).toMatchObject({ cards: 0, schedules: 0, channels: 0, rooms: 0, workflows: 0, projects: 0 });
    expect(result).not.toHaveProperty('nextRunAt');
  });

  it('survives the partial rows a real store holds', () => {
    // Regression: a project created by the quick-create drawer is `{ name,
    // description, status }` — no `nodes` — and reading `project.nodes.some(…)`
    // crashed the whole panel with "Cannot read properties of undefined".
    const partialSources = {
      tasks: [],
      schedules: [],
      channels: [{ id: 'c1' }],
      workflows: [{ id: 'w1' }],
      projects: [{ id: 'p1', name: 'Fresh project' }],
      skills: [],
      rooms: [{}, { agentIds: undefined }],
    } as unknown as typeof SOURCES;

    const result = agentAssociations(agent({ id: 'a1' }), partialSources);

    expect(result).toMatchObject({ channels: 0, rooms: 0, workflows: 0, projects: 0, skills: 0 });
  });

  it('survives an agent row with no skill or workflow lists', () => {
    // An agent imported from JSON, or written by an older build, may carry neither.
    const { skillIds: _skills, workflowIds: _workflows, ...bare } = agent({ id: 'a1' });

    const result = agentAssociations(bare as Agent, SOURCES);

    expect(result).toMatchObject({ skills: 0, attachedWorkflows: 0, skillCategories: [] });
  });

  it('ignores a malformed graph node rather than throwing', () => {
    const messy = {
      ...SOURCES,
      projects: [{ id: 'p1', nodes: [null, { type: 'agent.ref' }] }],
    } as unknown as typeof SOURCES;

    expect(agentAssociations(agent({ id: 'a1' }), messy).projects).toBe(0);
  });

  it('maps a whole roster at once', () => {
    const map = associationsFor([agent({ id: 'a1' }), agent({ id: 'a2' })], SOURCES);

    expect(map.get('a1')?.cards).toBe(2);
    expect(map.get('a2')?.cards).toBe(0);
  });
});

describe('scheduledRunsByDay', () => {
  it('counts only enabled schedules with a computed next run, on their own day', () => {
    const days = windowDayKeys(new Date('2026-06-10T12:00:00.000Z'), 7);
    // Built from a day key rather than a UTC instant: `new Date('YYYY-MM-DDTHH:MM:SS')`
    // is local time, so the schedule lands on that day in every timezone.
    const target = days[3]!;
    const at = (hour: number) => new Date(`${target}T${String(hour).padStart(2, '0')}:00:00`).toISOString();
    const schedules = [
      { id: 's1', agentId: 'a1', enabled: true, nextRunAt: at(9) },
      { id: 's2', agentId: 'a1', enabled: true, nextRunAt: at(18) },
      { id: 's3', agentId: 'a1', enabled: false, nextRunAt: at(11) },
      { id: 's4', agentId: 'a1', enabled: true },
      { id: 's5', enabled: true, nextRunAt: at(9) },
      { id: 's6', agentId: 'a1', enabled: true, nextRunAt: 'not-a-date' },
    ] as unknown as TaskSchedule[];

    const result = scheduledRunsByDay(schedules, [agent({ id: 'a1', name: 'JAYNE' })], days);

    // Two from s1/s2: the disabled, the computed-less, the agent-less and the
    // unparseable ones do not count.
    expect(result.reduce((sum, day) => sum + day.total, 0)).toBe(2);
    const day = result.find((entry) => entry.date === target)!;
    expect(day.perAgent).toEqual([{ agentId: 'a1', name: 'JAYNE', color: '#0ea5e9', count: 2 }]);
  });
});

describe('agentKpis', () => {
  const base = {
    agents: [
      agent({ id: 'a1', status: 'active' }),
      agent({ id: 'a2', status: 'busy' }),
      agent({ id: 'a3', status: 'disabled' }),
    ],
    schedules: [
      { id: 's1', agentId: 'a1', enabled: true, nextRunAt: '2026-06-11T09:00:00.000Z' },
    ] as unknown as TaskSchedule[],
    working: 1,
  };

  it('reports the roster, the runs and their coverage', () => {
    const kpis = agentKpis({
      ...base,
      runs: [run({ id: '1', durationMs: 1000, tokens: { completion: 40 } }), run({ id: '2', status: 'failed' })],
      previousRuns: [run({ id: '3' })],
    });
    const byKey = Object.fromEntries(kpis.map((kpi) => [kpi.key, kpi]));

    expect(byKey.online?.value).toBe('2 / 3');
    expect(byKey.online?.detail).toBe('1 running now');
    expect(byKey.tasks?.value).toBe('2');
    expect(byKey.tasks?.delta).toBe(100);
    // One of two runs measured a duration, so the caption says so.
    expect(byKey.quality?.detail).toContain('measured 1 of 2');
    expect(byKey.tokens?.value).toBe('40');
    expect(byKey.tokens?.detail).toBe('reported by 1 of 2 runs');
    expect(byKey.scheduled?.value).toBe('1');
  });

  it('shows an em dash rather than a zero when nothing was measured', () => {
    const kpis = agentKpis({ ...base, runs: [], previousRuns: [], working: 0 });
    const byKey = Object.fromEntries(kpis.map((kpi) => [kpi.key, kpi]));

    expect(byKey.tasks?.value).toBe('0');
    expect(byKey.quality?.value).toBe('—');
    expect(byKey.quality?.detail).toBe('nothing finished in this window');
    expect(byKey.tokens?.value).toBe('—');
    expect(byKey.tokens?.detail).toBe('no runtime reported token counts');
    expect(byKey.scheduled?.detail).toBe('next ' + new Date('2026-06-11T09:00:00.000Z').toLocaleString());
  });

  it('says a paused schedule is paused rather than showing a next run', () => {
    const kpis = agentKpis({
      ...base,
      schedules: [
        { id: 's1', agentId: 'a1', enabled: false, nextRunAt: '2026-06-11T09:00:00.000Z' },
      ] as unknown as TaskSchedule[],
      runs: [],
      previousRuns: [],
    });

    expect(kpis.find((kpi) => kpi.key === 'scheduled')?.value).toBe('0');
    expect(kpis.find((kpi) => kpi.key === 'scheduled')?.detail).toBe('1 paused');
  });
});

describe('duplicateAgentPayload', () => {
  it('copies the configuration, drops the identity and starts idle', () => {
    const payload = duplicateAgentPayload(
      agent({ id: 'a1', name: 'JAYNE', status: 'busy', skillIds: ['sk1'], runCount: 12 }),
    );

    expect(payload).toMatchObject({ name: 'JAYNE copy', status: 'idle', runCount: 0, skillIds: ['sk1'] });
    expect(payload).not.toHaveProperty('id');
    expect(payload).not.toHaveProperty('createdAt');
  });
});

describe('deleteImpact', () => {
  const none = {
    cards: 0,
    cardsDone: 0,
    schedules: 0,
    schedulesEnabled: 0,
    channels: 0,
    rooms: 0,
    workflows: 0,
    projects: 0,
    skillCategories: [],
    skills: 0,
    attachedWorkflows: 0,
  };

  it('spells out what is not cascaded', () => {
    const message = deleteImpact(agent({ name: 'JAYNE' }), { ...none, cards: 2, schedules: 1, channels: 1 });

    expect(message).toContain('recorded runs stay in the activity log');
    expect(message).toContain('1 schedule, 1 channel, 2 board cards');
  });

  it('says nothing references it when nothing does', () => {
    expect(deleteImpact(agent(), none)).toContain('Nothing references it.');
  });
});
