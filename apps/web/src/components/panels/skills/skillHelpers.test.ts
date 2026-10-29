import { describe, expect, it } from 'vitest';
import type { RuntimeStatus, Skill, SkillRun, SkillVersion } from '@lofiaistudio/shared';
import {
  FAILING_MIN_RUNS,
  filterSkills,
  isCustomSkill,
  isFailing,
  latestVersionBySkill,
  matchesStatusFilter,
  mostUsedSkills,
  skillAssociations,
  skillAttentionRows,
  skillAvailability,
  skillCategoryCounts,
  skillDeleteImpact,
  skillEntries,
  skillKpis,
  skillRunStats,
  skillStatusOptions,
  sortSkills,
} from './skillHelpers';

/**
 * The panel's honesty rules, pinned.
 *
 * These are the assertions the redesign exists for: a figure nobody measured must not read as a
 * zero, a link count must be a real lookup, and a skill that cannot run must say why.
 */

const DAY = ['2026-10-24', '2026-10-23', '2026-10-22'];
const NOW = '2026-10-24T12:00:00.000Z';

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 's1',
    name: 'domain.check_availability',
    category: 'Domain',
    description: 'Track domain availability.',
    cost: 'Free',
    enabled: true,
    executionType: 'http',
    endpoint: 'https://api.test/{domain}',
    method: 'GET',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function run(overrides: Partial<SkillRun> = {}): SkillRun {
  return {
    id: 'r1',
    skillId: 's1',
    skillName: 'domain.check_availability',
    trigger: 'panel',
    status: 'completed',
    startedAt: NOW,
    ...overrides,
  };
}

function runtime(type: string, connected: boolean): RuntimeStatus {
  return { type: type as RuntimeStatus['type'], connected, endpoint: '', models: [] };
}

function version(overrides: Partial<SkillVersion> = {}): SkillVersion {
  return {
    id: 'v1',
    skillId: 's1',
    versionNumber: 1,
    name: 'domain.check_availability',
    category: 'Domain',
    description: 'Track domain availability.',
    enabled: true,
    executionType: 'http',
    endpoint: 'https://api.test/{domain}',
    method: 'GET',
    cost: 'Free',
    createdAt: NOW,
    ...overrides,
  };
}

describe('skillRunStats', () => {
  it('counts a skip in the total but never in the success rate', () => {
    const stats = skillRunStats(
      [run({ id: 'a', status: 'completed' }), run({ id: 'b', status: 'failed' }), run({ id: 'c', status: 'skipped' })],
      DAY,
    );

    expect(stats.runs).toBe(3);
    expect(stats.skipped).toBe(1);
    // 1 of 2 finished — the skip is neither a success nor a failure.
    expect(stats.successRate).toBe(50);
  });

  it('reports no rate at all when nothing finished', () => {
    const stats = skillRunStats([run({ status: 'skipped' })], DAY);
    expect(stats.successRate).toBeNull();
  });

  it('averages only the runs that measured a duration, and says how many', () => {
    const stats = skillRunStats(
      [run({ id: 'a', durationMs: 100 }), run({ id: 'b', durationMs: 300 }), run({ id: 'c' })],
      DAY,
    );

    expect(stats.avgDurationMs).toBe(200);
    expect(stats.measuredDurations).toBe(2);
  });

  it('reports no average rather than zero when nothing measured one', () => {
    // A workflow trigger records no duration, so its skill's latency is unknown — not instant.
    const stats = skillRunStats([run(), run({ id: 'b' })], DAY);
    expect(stats.avgDurationMs).toBeNull();
    expect(stats.measuredDurations).toBe(0);
  });

  it('records the triggers seen in the window', () => {
    const stats = skillRunStats(
      [run({ id: 'a' }), run({ id: 'b', trigger: 'agent' }), run({ id: 'c', trigger: 'agent' })],
      DAY,
    );
    expect([...stats.triggers].sort()).toEqual(['agent', 'panel']);
  });
});

describe('skillAssociations', () => {
  it('counts real references and reads a partial row without throwing', () => {
    const result = skillAssociations(skill(), {
      agents: [
        { id: 'a1', name: 'JAYNE', skillIds: ['s1'] },
        { id: 'a2', name: 'Nova' },
      ],
      // A workflow from the quick-create drawer has no `nodes` at all.
      workflows: [
        { id: 'w1', name: 'Node-less' },
        { id: 'w2', name: 'Uses it', nodes: [{ type: 'skill', config: { skillId: 's1' } }] },
      ],
    });

    expect(result).toEqual({
      agents: 1,
      agentNames: ['JAYNE'],
      workflows: 1,
      workflowNames: ['Uses it'],
      total: 2,
    });
  });

  it('answers a real zero when nothing references the skill', () => {
    const result = skillAssociations(skill(), { agents: [], workflows: [] });
    expect(result.total).toBe(0);
    expect(result.agentNames).toEqual([]);
  });
});

describe('skillAvailability', () => {
  it('is available with no declared requirement', () => {
    expect(skillAvailability(skill(), []).unavailable).toBe(false);
  });

  it('is unavailable when the declared runtime is offline or absent', () => {
    const offline = skillAvailability(skill({ requires: 'comfyui' }), [runtime('comfyui', false)]);
    expect(offline).toMatchObject({ unavailable: true, requires: 'comfyui' });
    expect(offline.reason).toContain('offline');

    const absent = skillAvailability(skill({ requires: 'comfyui' }), []);
    expect(absent.unavailable).toBe(true);
    expect(absent.reason).toContain('no runtime');
  });

  it('is available when the declared runtime is connected', () => {
    expect(skillAvailability(skill({ requires: 'comfyui' }), [runtime('comfyui', true)])).toMatchObject({
      unavailable: false,
      requires: 'comfyui',
    });
  });

  it('flags a configuration the executor would refuse', () => {
    expect(skillAvailability(skill({ executionType: 'http', endpoint: '' }), []).unavailable).toBe(true);
    expect(skillAvailability(skill({ executionType: 'workflow', workflowId: '' }), []).unavailable).toBe(true);
  });

  it('does not call an internal skill unavailable', () => {
    // Nothing is missing on the user's side: this build simply has no executor for it, which the
    // editor says and the run log records as a skip.
    expect(skillAvailability(skill({ executionType: 'internal' }), []).unavailable).toBe(false);
  });

  it('reads a studio skill through its operation, not through `requires`', () => {
    // A studio operation resolves its own model at run time, so a runtime declaration on the row
    // would be a field nothing reads.
    const requiresRuntimes: never[] = [];
    expect(
      skillAvailability(skill({ executionType: 'studio', operation: 'text.complete' }), requiresRuntimes).unavailable,
    ).toBe(false);
    expect(
      skillAvailability(skill({ executionType: 'studio', operation: 'channel.post_message' }), requiresRuntimes).reason,
    ).toContain('chat channel');
  });

  it('marks a studio skill with no operation as unavailable', () => {
    // Nothing would run, so "ready" would be the exact opposite of the truth.
    expect(skillAvailability(skill({ executionType: 'studio', operation: undefined }), []).unavailable).toBe(true);
    expect(
      skillAvailability(skill({ executionType: 'studio', operation: 'image.upscale' as never }), []).unavailable,
    ).toBe(true);
  });
});

describe('skillEntries and versions', () => {
  const sources = (runs: SkillRun[] = [], versions: SkillVersion[] = [], runtimes: RuntimeStatus[] = []) => ({
    runs,
    dayKeys: DAY,
    associations: new Map(),
    runtimes,
    versions,
    isStarred: () => false,
  });

  it('gives a skill with no runs zeros, and no rate or average', () => {
    const entry = skillEntries([skill()], sources())[0]!;

    expect(entry.stats.runs).toBe(0);
    expect(entry.stats.successRate).toBeNull();
    expect(entry.stats.avgDurationMs).toBeNull();
    expect(entry.associations.total).toBe(0);
    expect(entry.version).toBeUndefined();
    expect(entry.editedSinceVersion).toBe(false);
  });

  it('picks the newest published version, not the last in the list', () => {
    const versions = [version({ id: 'v3', versionNumber: 3 }), version({ id: 'v1', versionNumber: 1 })];
    expect(latestVersionBySkill(versions).get('s1')).toMatchObject({ id: 'v3' });
  });

  it('marks a skill edited only when it differs from its newest version', () => {
    const versions = [version({ versionNumber: 3 })];
    expect(skillEntries([skill()], sources([], versions))[0]!.editedSinceVersion).toBe(false);
    expect(skillEntries([skill({ description: 'Reworded.' })], sources([], versions))[0]!.editedSinceVersion).toBe(
      true,
    );
  });

  it('never marks an unversioned skill as edited', () => {
    // Nothing was published, so there is nothing to have changed since.
    expect(skillEntries([skill({ description: 'Anything.' })], sources())[0]!.editedSinceVersion).toBe(false);
  });
});

describe('filters and sort', () => {
  const prefs = { getTags: () => [] as string[] };
  const filters = {
    tab: 'installed' as const,
    search: '',
    category: '',
    execution: '',
    status: 'all' as const,
    starredOnly: false,
    sort: 'name' as const,
  };
  const entryFor = (overrides: Partial<Skill> = {}, runs: SkillRun[] = []) =>
    skillEntries([skill(overrides)], {
      runs,
      dayKeys: DAY,
      associations: new Map(),
      runtimes: [],
      versions: [],
      isStarred: () => false,
    })[0]!;

  it('counts seeded and ComfyUI skills out of the Custom tab, and unknown provenance in', () => {
    expect(isCustomSkill(skill({ source: 'seed' }))).toBe(false);
    expect(isCustomSkill(skill({ source: 'comfyui' }))).toBe(false);
    expect(isCustomSkill(skill({ source: 'user' }))).toBe(true);
    // A row written before the field existed was almost certainly written by a person.
    expect(isCustomSkill(skill())).toBe(true);
  });

  it('searches the name, description, endpoint and tags', () => {
    const entry = entryFor();
    expect(filterSkills([entry], { ...filters, search: 'domain' }, prefs)).toHaveLength(1);
    expect(filterSkills([entry], { ...filters, search: 'api.test' }, prefs)).toHaveLength(1);
    expect(filterSkills([entry], { ...filters, search: 'nope' }, prefs)).toHaveLength(0);
    expect(filterSkills([entry], { ...filters, search: 'tagged' }, { getTags: () => ['tagged'] })).toHaveLength(1);
  });

  it('filters by category, execution and the status axes', () => {
    const entry = entryFor();
    expect(filterSkills([entry], { ...filters, category: 'Domain' }, prefs)).toHaveLength(1);
    expect(filterSkills([entry], { ...filters, category: 'Image' }, prefs)).toHaveLength(0);
    expect(filterSkills([entry], { ...filters, execution: 'http' }, prefs)).toHaveLength(1);
    expect(filterSkills([entry], { ...filters, execution: 'internal' }, prefs)).toHaveLength(0);
    expect(filterSkills([entry], { ...filters, status: 'never-run' }, prefs)).toHaveLength(1);
    expect(filterSkills([entry], { ...filters, status: 'disabled' }, prefs)).toHaveLength(0);
  });

  it('calls a skill failing only with enough finished runs and a low rate', () => {
    expect(isFailing(entryFor({}, [run({ status: 'failed' })]))).toBe(false);

    const failing = entryFor(
      {},
      Array.from({ length: FAILING_MIN_RUNS }, (_, index) => run({ id: `r${index}`, status: 'failed' })),
    );
    expect(isFailing(failing)).toBe(true);
    expect(matchesStatusFilter(failing, 'failing')).toBe(true);
  });

  it('sorts a measurement-backed column with unmeasured rows last', () => {
    const measured = entryFor({ id: 's1', name: 'a' }, [run({ durationMs: 10 })]);
    const unmeasured = entryFor({ id: 's2', name: 'b' }, [run({ skillId: 's2' })]);

    // `b` has no measured run, so it is not "fastest" — it goes last.
    expect(sortSkills([unmeasured, measured], 'latency').map((entry) => entry.skill.name)).toEqual(['a', 'b']);
    expect(sortSkills([measured, unmeasured], 'runs').map((entry) => entry.skill.name)).toEqual(['a', 'b']);
  });

  it('offers only the status filters something matches', () => {
    expect(skillStatusOptions([entryFor({ enabled: false })])).toEqual(['all', 'never-run', 'disabled']);
    expect(skillStatusOptions([entryFor()])).toEqual(['all', 'never-run']);
  });

  it('counts skills per category, most-populated first', () => {
    expect(
      skillCategoryCounts([
        skill({ id: 'a', category: 'Web' }),
        skill({ id: 'b', category: 'Web' }),
        skill({ id: 'c', category: 'Image' }),
        skill({ id: 'd', category: '' }),
      ]),
    ).toEqual([
      { category: 'Web', count: 2 },
      { category: 'Image', count: 1 },
      { category: 'Uncategorised', count: 1 },
    ]);
  });
});

describe('skillKpis', () => {
  const entriesFor = (skills: Skill[], runs: SkillRun[]) =>
    skillEntries(skills, {
      runs,
      dayKeys: DAY,
      associations: new Map(),
      runtimes: [],
      versions: [],
      isStarred: () => false,
    });

  it('shows a dash, not a zero, for a figure nobody measured', () => {
    const kpis = skillKpis({ skills: [skill()], entries: entriesFor([skill()], []), runs: [], previousRuns: [] });

    expect(kpis.find((kpi) => kpi.key === 'quality')?.value).toBe('—');
    expect(kpis.find((kpi) => kpi.key === 'latency')?.value).toBe('—');
    expect(kpis.find((kpi) => kpi.key === 'latency')?.detail).toBe('no run measured a duration');
    expect(kpis.find((kpi) => kpi.key === 'runs')?.detail).toBe('nothing ran in this window');
  });

  it('says what the average covers when only some runs measured one', () => {
    const kpis = skillKpis({
      skills: [skill()],
      entries: entriesFor([skill()], [run({ durationMs: 20 })]),
      runs: [run({ id: 'a', durationMs: 20 }), run({ id: 'b' })],
      previousRuns: [],
    });

    expect(kpis.find((kpi) => kpi.key === 'latency')?.detail).toBe('measured 1 of 2 runs');
  });

  it('carries a delta for the two figures that have a previous window', () => {
    const kpis = skillKpis({
      skills: [skill()],
      entries: entriesFor([skill()], [run(), run({ id: 'b' })]),
      runs: [run(), run({ id: 'b' })],
      // The previous window ran once, and that run was skipped — so there is a baseline for the
      // run count but none for the success rate.
      previousRuns: [run({ id: 'c', status: 'skipped' })],
    });

    expect(kpis.find((kpi) => kpi.key === 'runs')?.delta).toBe(100);
    expect(kpis.find((kpi) => kpi.key === 'quality')?.delta).toBeNull();
  });

  it('groups the unavailable skills by what they need', () => {
    const skills = [
      skill({ id: 'a', requires: 'comfyui' }),
      skill({ id: 'b', requires: 'comfyui' }),
      skill({ id: 'c', endpoint: '' }),
    ];
    const entries = skillEntries(skills, {
      runs: [],
      dayKeys: DAY,
      associations: new Map(),
      runtimes: [],
      versions: [],
      isStarred: () => false,
    });

    const unavailable = skillKpis({ skills, entries, runs: [], previousRuns: [] }).find(
      (kpi) => kpi.key === 'unavailable',
    );

    expect(unavailable?.value).toBe('3');
    expect(unavailable?.detail).toBe('2 need comfyui · 1 misconfigured');
  });
});

describe('attention and the most-used list', () => {
  const entriesFor = (skills: Skill[], runs: SkillRun[] = []) =>
    skillEntries(skills, {
      runs,
      dayKeys: DAY,
      associations: new Map(),
      runtimes: [],
      versions: [],
      isStarred: () => false,
    });

  it('produces no row when there is nothing to report', () => {
    const entries = entriesFor([skill()], [run()]);
    expect(skillAttentionRows(entries)).toEqual([]);
  });

  it('offers the Servers page only when a runtime is the reason', () => {
    const entries = entriesFor([skill({ requires: 'comfyui' })]);
    const [row] = skillAttentionRows(entries);

    expect(row).toMatchObject({ kind: 'unavailable', tone: 'err' });
    expect(row?.action?.label).toBe('Open Servers');
    expect(row?.action?.skillId).toBeUndefined();
  });

  it('opens the worst failing skill, and says how bad it is', () => {
    const runs = Array.from({ length: FAILING_MIN_RUNS }, (_, index) =>
      run({ id: `r${index}`, status: index === 0 ? 'completed' : 'failed' }),
    );
    const entries = entriesFor([skill()], runs);
    const failing = skillAttentionRows(entries).find((row) => row.kind === 'failing');

    expect(failing?.title).toContain('below 90% success');
    expect(failing?.action).toEqual({ label: 'Inspect', skillId: 's1' });
  });

  it('lists only the skills that have actually run, most-used first', () => {
    const entries = entriesFor(
      [skill({ id: 'a', name: 'a' }), skill({ id: 'b', name: 'b' }), skill({ id: 'c', name: 'c' })],
      [
        run({ id: 'r1', skillId: 'b' }),
        run({ id: 'r2', skillId: 'b' }),
        run({ id: 'r3', skillId: 'a' }),
        run({ id: 'r4', skillId: 'a' }),
        run({ id: 'r5', skillId: 'a' }),
      ],
    );

    expect(mostUsedSkills(entries).map((entry) => entry.skill.name)).toEqual(['a', 'b']);
  });

  it('spells out what deleting a skill does, and that nothing cascades', () => {
    const [entry] = skillEntries([skill()], {
      runs: [run()],
      dayKeys: DAY,
      associations: new Map([
        ['s1', { agents: 2, agentNames: ['JAYNE', 'Nova'], workflows: 1, workflowNames: ['Publish'], total: 3 }],
      ]),
      runtimes: [],
      versions: [version({ versionNumber: 2 })],
      isStarred: () => false,
    });

    const impact = skillDeleteImpact(entry!);
    expect(impact).toContain('2 agents and 1 workflow still reference it');
    expect(impact).toContain('1 recorded run in this window go with it');
    expect(impact).toContain('2 published versions are deleted');
    expect(impact).toContain('cannot be undone');
  });
});
