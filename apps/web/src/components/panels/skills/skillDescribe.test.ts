import { describe, expect, it } from 'vitest';
import {
  applyDescribedSkill,
  draftFromDescription,
  describeSkillPrompt,
  draftForTemplate,
  emptySkillDraft,
  schemaTextFromInputs,
} from './skillEditorHelpers';

/** The four starting points, and the "describe it" path's total parsing. */

describe('draftForTemplate', () => {
  it('starts an HTTP skill with a template endpoint and its inputs', () => {
    const draft = draftForTemplate('http');
    expect(draft.executionType).toBe('http');
    expect(draft.endpoint).toContain('{id}');
    expect(draft.configSchema).toContain('"id"');
  });

  it('starts a ComfyUI skill with the requirement it actually has', () => {
    const draft = draftForTemplate('comfyui');
    expect(draft).toMatchObject({ category: 'ComfyUI', executionType: 'internal', requires: 'comfyui' });
  });

  it('starts blank when asked for blank', () => {
    expect(draftForTemplate('blank')).toEqual(emptySkillDraft());
  });
});

describe('draftFromDescription', () => {
  it('derives a name and a category from the sentence', () => {
    const draft = draftFromDescription('Check whether a domain is free using an API endpoint');
    expect(draft.name.startsWith('web.')).toBe(true);
    expect(draft.category).toBe('Web');
    expect(draft.executionType).toBe('http');
  });

  it('uses the placeholders in the description as the inputs', () => {
    const draft = draftFromDescription('Fetch https://api.test/{repo}/{branch}');
    expect(draft.configSchema).toContain('"repo"');
    expect(draft.configSchema).toContain('"branch"');
  });

  it('always answers a usable draft, even for a sentence with nothing in it', () => {
    const draft = draftFromDescription('');
    expect(draft.name).toContain('.');
    expect(draft.category).toBe('Custom');
  });
});

describe('applyDescribedSkill', () => {
  it('folds a JSON reply into the draft', () => {
    const applied = applyDescribedSkill(
      emptySkillDraft(),
      JSON.stringify({
        name: 'domain.check',
        category: 'Domain',
        description: 'Checks a domain.',
        executionType: 'http',
        endpoint: 'https://api.test/{domain}',
        inputs: [{ name: 'domain', type: 'string', required: true, description: 'Domain to check' }],
      }),
    );

    expect(applied).toMatchObject({ name: 'domain.check', category: 'Domain', executionType: 'http' });
    expect(applied.configSchema).toContain('"domain"');
  });

  it('tolerates fences and surrounding prose', () => {
    const applied = applyDescribedSkill(
      emptySkillDraft(),
      'Sure!\n```json\n{"name":"a.b","category":"Web"}\n```\nHope that helps.',
    );
    expect(applied).toMatchObject({ name: 'a.b', category: 'Web' });
  });

  it('leaves the draft alone when the reply is not JSON', () => {
    const draft = { ...emptySkillDraft(), name: 'kept' };
    expect(applyDescribedSkill(draft, 'I cannot do that.')).toEqual(draft);
  });

  it('ignores a field of the wrong shape rather than trusting it', () => {
    const applied = applyDescribedSkill(
      { ...emptySkillDraft(), name: 'kept', category: 'Web' },
      JSON.stringify({ name: 42, category: null, executionType: 'telepathy', inputs: 'nope' }),
    );

    expect(applied.name).toBe('kept');
    expect(applied.category).toBe('Web');
    expect(applied.executionType).toBe('http');
  });
});

describe('describeSkillPrompt', () => {
  it('asks for JSON only, and quotes the request', () => {
    const prompt = describeSkillPrompt('Check a domain');
    expect(prompt).toContain('JSON only');
    expect(prompt).toContain('Check a domain');
    // The shape it asks for is the one `applyDescribedSkill` parses.
    expect(prompt).toContain('"inputs"');
  });
});

describe('schemaTextFromInputs', () => {
  it('answers an empty string for no rows, so the field can be cleared', () => {
    expect(schemaTextFromInputs([])).toBe('');
  });
});
