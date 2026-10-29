import { describe, expect, it } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';
import {
  draftProblem,
  draftToPayload,
  duplicateSkillPayload,
  emptySkillDraft,
  importEntries,
  inputsFromSkill,
  inputsFromSchemaText,
  schemaIsTableEditable,
  schemaTextFromInputs,
  skillDraftDirty,
  skillDraftIsEmpty,
  skillImportPayload,
  skillToDraft,
  testValuesFor,
} from './skillEditorHelpers';

/**
 * The editor's conversion rules.
 *
 * The two that matter most: a **cleared** field has to survive the round trip (the wire is JSON, so
 * `undefined` would simply vanish and the stored value would survive), and nothing here may throw on
 * a half-typed form, because the dirty marker runs during render.
 */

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
    runInputDefaults: { domain: 'example.com' },
    configSchema: { type: 'object', properties: { domain: { type: 'string', description: 'Domain to check' } } },
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('draft and payload', () => {
  it('round-trips a stored skill', () => {
    const draft = skillToDraft(skill());
    expect(skillDraftDirty(draft, skill())).toBe(false);
    expect(draftToPayload(draft)).toMatchObject({
      name: 'domain.check_availability',
      endpoint: 'https://api.test/{domain}',
    });
  });

  it('empties a field that does not apply to the execution type', () => {
    // Switching HTTP → internal must clear the endpoint, or the stored row keeps one nothing reads.
    const payload = draftToPayload({ ...skillToDraft(skill()), executionType: 'internal' });
    expect(payload.endpoint).toBe('');
    expect(payload.workflowId).toBe('');
  });

  it('sends a cleared JSON field as an empty object rather than dropping it', () => {
    // `JSON.stringify` drops `undefined`, so an omitted field would leave the stored schema in
    // place — a clear that silently did not clear.
    const payload = draftToPayload({ ...skillToDraft(skill()), configSchema: '', runInputDefaults: '  ' });
    expect(payload.configSchema).toEqual({});
    expect(payload.runInputDefaults).toEqual({});
  });

  it('never writes the retired counters back', () => {
    const payload = draftToPayload(skillToDraft(skill())) as Record<string, unknown>;
    expect('usedBy' in payload).toBe(false);
    expect('runs7d' in payload).toBe(false);
    expect('avgLatency' in payload).toBe(false);
  });

  it('carries the studio operation, and clears it for another kind', () => {
    const studio = skillToDraft(skill({ executionType: 'studio', operation: 'text.complete', endpoint: undefined }));
    expect(studio.operation).toBe('text.complete');
    expect(draftToPayload(studio).operation).toBe('text.complete');

    // Switching away from `studio` must clear it, for the same reason the endpoint is cleared.
    expect(draftToPayload({ ...studio, executionType: 'internal' }).operation).toBe('');
    expect(draftToPayload({ ...emptySkillDraft(), executionType: 'studio', operation: '' }).operation).toBe('');
  });

  it('does not throw on a half-typed JSON blob, and reports it instead', () => {
    const draft = { ...skillToDraft(skill()), configSchema: '{ "type": ' };
    expect(() => draftToPayload(draft)).not.toThrow();
    expect(draftProblem(draft)).toContain('Config schema');
  });

  it('blocks a save that would leave an unrunnable skill', () => {
    expect(draftProblem({ ...emptySkillDraft(), name: 'x', executionType: 'http', endpoint: '' })).toContain(
      'endpoint',
    );
    expect(draftProblem({ ...emptySkillDraft(), name: 'x', executionType: 'workflow' })).toContain('workflow');
    expect(draftProblem({ ...emptySkillDraft(), name: 'x', executionType: 'studio' })).toContain('operation');
    expect(draftProblem({ ...emptySkillDraft(), name: '' })).toContain('name');
    expect(draftProblem({ ...emptySkillDraft(), name: 'x', executionType: 'internal' })).toBeNull();
    expect(
      draftProblem({ ...emptySkillDraft(), name: 'x', executionType: 'studio', operation: 'text.complete' }),
    ).toBeNull();
  });

  it('treats a blank new draft as empty, so Discard can skip the prompt', () => {
    expect(skillDraftIsEmpty(emptySkillDraft())).toBe(true);
    expect(skillDraftIsEmpty({ ...emptySkillDraft(), name: 'x' })).toBe(false);
  });
});

describe('inputs', () => {
  it('derives the rows from the schema, and the required flag from its list', () => {
    const rows = inputsFromSkill(
      skill({
        configSchema: {
          type: 'object',
          properties: { domain: { type: 'string', description: 'Domain to check' }, limit: { type: 'number' } },
          required: ['domain'],
        },
      }),
    );

    expect(rows).toEqual([
      { name: 'domain', type: 'string', required: true, description: 'Domain to check' },
      { name: 'limit', type: 'number', required: false, description: '' },
    ]);
  });

  it('falls back to the keys of the defaults when there is no schema', () => {
    // The same fallback the server's `buildToolParameters` uses, so the form the user tests with and
    // the tool schema an agent is handed cannot disagree about what a skill takes.
    expect(inputsFromSkill({ configSchema: undefined, runInputDefaults: { q: 'x', n: 3 } })).toEqual([
      { name: 'q', type: 'string', required: true, description: '' },
      { name: 'n', type: 'number', required: true, description: '' },
    ]);
  });

  it('refuses to edit a nested or enum schema in the table', () => {
    expect(schemaIsTableEditable({ type: 'object', properties: { a: { type: 'string' } } })).toBe(true);
    expect(schemaIsTableEditable({ type: 'object', properties: { a: { enum: ['x'] } } })).toBe(false);
    expect(schemaIsTableEditable({ type: 'object', properties: { a: { type: 'object', properties: {} } } })).toBe(
      false,
    );
    expect(schemaIsTableEditable(undefined)).toBe(true);
  });

  it('writes a schema from the rows and reads it back', () => {
    const text = schemaTextFromInputs([
      { name: 'domain', type: 'string', required: true, description: 'Domain to check' },
      { name: 'limit', type: 'number', required: false, description: '' },
    ]);

    expect(JSON.parse(text)).toEqual({
      type: 'object',
      properties: { domain: { type: 'string', description: 'Domain to check' }, limit: { type: 'number' } },
      required: ['domain'],
    });
    expect(inputsFromSchemaText(text)).toEqual([
      { name: 'domain', type: 'string', required: true, description: 'Domain to check' },
      { name: 'limit', type: 'number', required: false, description: '' },
    ]);
  });

  it('builds test values from the defaults, omitting an empty box rather than sending ""', () => {
    expect(testValuesFor(skill(), {})).toEqual({ domain: 'example.com' });
    expect(testValuesFor(skill(), { domain: '' })).toEqual({});
  });
});

describe('duplicate and import', () => {
  it('copies the body, renames it, and gives the copy its own provenance', () => {
    const payload = duplicateSkillPayload(skill({ source: 'comfyui' }));

    expect(payload.name).toBe('domain.check_availability_copy');
    expect(payload.endpoint).toBe('https://api.test/{domain}');
    // A duplicate was written by a person, not materialised from a node class.
    expect(payload.source).toBe('user');
    expect('id' in payload).toBe(false);
    expect('createdAt' in payload).toBe(false);
  });

  it('takes one object or an array of them', () => {
    expect(importEntries({ name: 'x' })).toHaveLength(1);
    expect(importEntries([{ name: 'x' }, { name: 'y' }])).toHaveLength(2);
  });

  it('imports a studio skill with its operation, and never guesses one', () => {
    // The kind has to survive the whitelist, or an exported studio skill comes back as `internal`
    // — a row that silently records a skip.
    const studio = skillImportPayload({ name: 'summarise', executionType: 'studio', operation: 'text.complete' });
    expect(studio).toMatchObject({ executionType: 'studio', operation: 'text.complete' });

    // An operation this build does not have is dropped rather than invented, so the write is
    // refused with the reason instead of the import quietly changing what the row does.
    const unknown = skillImportPayload({ name: 'upscaler', executionType: 'studio', operation: 'image.upscale' });
    expect(unknown).toMatchObject({ executionType: 'studio' });
    expect(unknown && 'operation' in unknown).toBe(false);
  });

  it('whitelists the imported fields, so a file cannot restore a fabricated counter', () => {
    const payload = skillImportPayload({
      name: 'imported.skill',
      category: 'Web',
      executionType: 'http',
      endpoint: 'https://a.test',
      // The retired fields, and the ones the server owns.
      usedBy: 42,
      runs7d: 999,
      avgLatency: '0.1s',
      id: 'existing-row',
      createdAt: '2020-01-01T00:00:00.000Z',
    }) as Record<string, unknown>;

    expect(payload).toMatchObject({ name: 'imported.skill', category: 'Web', source: 'imported' });
    for (const key of ['usedBy', 'runs7d', 'avgLatency', 'id', 'createdAt']) {
      expect(key in payload).toBe(false);
    }
  });

  it('refuses an import with no name, and defaults the rest', () => {
    expect(skillImportPayload({ category: 'Web' })).toBeNull();
    expect(skillImportPayload('not an object')).toBeNull();

    expect(skillImportPayload({ name: 'bare' })).toMatchObject({
      name: 'bare',
      category: 'Imported',
      enabled: true,
      executionType: 'internal',
      method: 'GET',
    });
  });
});
