import { describe, expect, it } from 'vitest';
import type { Skill } from './types/skills.js';
import type { SkillVersion } from './types/skillVersions.js';
import {
  latestSkillVersion,
  nextSkillVersionNumber,
  skillDiffersFromVersion,
  skillRestorePatch,
  skillSnapshot,
} from './skillVersions.js';

/**
 * The snapshot/restore rules.
 *
 * These are pure, so they are tested here rather than through a route: the interesting
 * behaviour is that a version is the *whole* editable body, and that restoring one clears a
 * field the version never had.
 */

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 's1',
    name: 'domain.check_availability',
    category: 'Domain',
    description: 'Track domain availability.',
    usedBy: 0,
    runs7d: 0,
    avgLatency: '—',
    cost: 'Free',
    enabled: true,
    executionType: 'http',
    endpoint: 'https://api.test/{domain}',
    method: 'GET',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

function version(overrides: Partial<SkillVersion> = {}): SkillVersion {
  return {
    id: 'v1',
    skillId: 's1',
    versionNumber: 1,
    ...skillSnapshot(skill()),
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('skillSnapshot', () => {
  it('copies the editable body and nothing derived', () => {
    const snapshot = skillSnapshot(skill());

    expect(snapshot).toEqual({
      name: 'domain.check_availability',
      category: 'Domain',
      description: 'Track domain availability.',
      enabled: true,
      executionType: 'http',
      endpoint: 'https://api.test/{domain}',
      method: 'GET',
      cost: 'Free',
    });
    // The retired counters and the timestamps are not part of a version.
    for (const key of ['usedBy', 'runs7d', 'avgLatency', 'id', 'createdAt', 'updatedAt']) {
      expect(key in snapshot).toBe(false);
    }
  });

  it('leaves an absent optional field out rather than recording an empty string', () => {
    const snapshot = skillSnapshot(skill({ executionType: 'internal', endpoint: undefined, method: undefined }));

    expect('endpoint' in snapshot).toBe(false);
    expect('method' in snapshot).toBe(false);
    // The required body is still there — a version is never partial.
    expect(snapshot.name).toBe('domain.check_availability');
    expect(snapshot.enabled).toBe(true);
  });

  it('does not record provenance, which a restore must not rewrite', () => {
    expect('source' in skillSnapshot(skill({ source: 'comfyui' }))).toBe(false);
  });

  it('records the studio operation a skill runs', () => {
    // `operation` is part of the editable body, so it has to be in the snapshot — a version
    // that dropped it could not put a studio skill back.
    const snapshot = skillSnapshot(skill({ executionType: 'studio', operation: 'text.complete' }));

    expect(snapshot.executionType).toBe('studio');
    expect(snapshot.operation).toBe('text.complete');
  });

  it('projects a version the same way, so the two sides compare', () => {
    expect(skillSnapshot(version())).toEqual(skillSnapshot(skill()));
  });
});

describe('nextSkillVersionNumber', () => {
  it('starts at 1', () => {
    expect(nextSkillVersionNumber([])).toBe(1);
  });

  it('is the highest published plus one', () => {
    expect(nextSkillVersionNumber([version({ versionNumber: 1 }), version({ versionNumber: 4 })])).toBe(5);
  });

  it('survives a version whose number cannot be read', () => {
    // `NaN` would render as `vNaN` in the panel.
    const broken = version({ versionNumber: Number.NaN });
    expect(nextSkillVersionNumber([broken, version({ versionNumber: 2 })])).toBe(3);
  });
});

describe('latestSkillVersion', () => {
  it('is undefined when nothing was published', () => {
    expect(latestSkillVersion([])).toBeUndefined();
  });

  it('picks the highest number, not the last in the list', () => {
    const latest = latestSkillVersion([
      version({ id: 'v3', versionNumber: 3 }),
      version({ id: 'v1', versionNumber: 1 }),
    ]);
    expect(latest?.id).toBe('v3');
  });
});

describe('skillDiffersFromVersion', () => {
  it('is false when the skill still matches the version', () => {
    expect(skillDiffersFromVersion(skill(), version())).toBe(false);
  });

  it('notices a changed field', () => {
    expect(skillDiffersFromVersion(skill({ description: 'Reworded.' }), version())).toBe(true);
  });

  it('notices a field the version never recorded', () => {
    // The version had no endpoint; the skill now has one.
    expect(skillDiffersFromVersion(skill({ endpoint: 'https://new.test' }), version({ endpoint: undefined }))).toBe(
      true,
    );
  });

  it('ignores the retired counters and the timestamps', () => {
    // A run must not make a skill look edited.
    expect(
      skillDiffersFromVersion(skill({ runs7d: 99, usedBy: 4, updatedAt: '2026-10-20T00:00:00.000Z' }), version()),
    ).toBe(false);
  });

  it('compares the object-valued fields', () => {
    const withSchema = skill({ configSchema: { type: 'object', properties: { a: { type: 'string' } } } });
    expect(skillDiffersFromVersion(withSchema, version())).toBe(true);
    expect(skillDiffersFromVersion(withSchema, version({ configSchema: withSchema.configSchema }))).toBe(false);
  });
});

describe('skillRestorePatch', () => {
  it('writes every editable field', () => {
    const patch = skillRestorePatch(version());

    expect(patch).toMatchObject({
      name: 'domain.check_availability',
      category: 'Domain',
      enabled: true,
      executionType: 'http',
      endpoint: 'https://api.test/{domain}',
    });
  });

  it('clears a field the version never had, rather than keeping the current value', () => {
    // The whole point: a restore that kept a newer endpoint would not be a restore.
    const patch = skillRestorePatch(version({ executionType: 'internal', endpoint: undefined, method: undefined }));

    expect('endpoint' in patch).toBe(true);
    expect(patch.endpoint).toBeUndefined();
    expect('method' in patch).toBe(true);
    expect(patch.method).toBeUndefined();
  });

  it('clears the operation when the version never had one', () => {
    // The same rule as the endpoint: a skill switched to `studio` after v1 must lose its
    // operation when v1 is restored, or the restore leaves it half-switched.
    const patch = skillRestorePatch(version());

    expect('operation' in patch).toBe(true);
    expect(patch.operation).toBeUndefined();
  });

  it('never writes provenance or the version bookkeeping', () => {
    const patch = skillRestorePatch(version());

    for (const key of ['id', 'skillId', 'versionNumber', 'createdAt', 'note', 'source', 'usedBy', 'runs7d']) {
      expect(key in patch).toBe(false);
    }
  });
});
