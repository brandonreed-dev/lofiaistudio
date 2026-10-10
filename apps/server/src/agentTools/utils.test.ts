import { describe, expect, it } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';
import { chunkTextForStream, extractQuotedName, findSkillByIdOrName, normalizeQuery } from './utils.js';

/**
 * Tests for the shared agent-tool helpers.
 *
 * All four are used by both the management tools and the tool runner, so a change
 * here moves several behaviours at once. They were at 40% — `chunkTextForStream`
 * and most of `extractQuotedName` had no cases.
 */

/** A skill with sensible defaults. */
function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'skill-1',
    name: 'Summarise',
    category: 'Text',
    description: '',
    usedBy: 0,
    runs7d: 0,
    avgLatency: '—',
    cost: 'Free',
    enabled: true,
    ...overrides,
  } as Skill;
}

describe('normalizeQuery', () => {
  it('trims a string', () => {
    expect(normalizeQuery('  summarise  ')).toBe('summarise');
  });

  it('stringifies anything that is not a string rather than throwing', () => {
    // It is called on values straight out of a model's tool arguments, so the
    // input is untrusted and may be any JSON type.
    expect(normalizeQuery(undefined)).toBe('');
    expect(normalizeQuery(null)).toBe('');
    expect(normalizeQuery(42)).toBe('42');
    expect(normalizeQuery(true)).toBe('true');
    expect(normalizeQuery({ a: 1 })).toBe('[object Object]');
  });

  it('treats whitespace-only input as empty', () => {
    expect(normalizeQuery('   \n\t ')).toBe('');
  });
});

describe('findSkillByIdOrName', () => {
  const skills = [skill(), skill({ id: 'skill-2', name: 'Translate' })];

  it('matches on the exact id', () => {
    expect(findSkillByIdOrName(skills, 'skill-2')?.name).toBe('Translate');
  });

  it('matches a name case-insensitively and around whitespace', () => {
    expect(findSkillByIdOrName(skills, '  translate ')?.id).toBe('skill-2');
    expect(findSkillByIdOrName(skills, 'TRANSLATE')?.id).toBe('skill-2');
  });

  it('returns undefined for an empty query rather than the first skill', () => {
    expect(findSkillByIdOrName(skills, '')).toBeUndefined();
    expect(findSkillByIdOrName(skills, '   ')).toBeUndefined();
  });

  it('returns undefined when nothing matches', () => {
    expect(findSkillByIdOrName(skills, 'nope')).toBeUndefined();
  });
});

describe('extractQuotedName', () => {
  it('reads a name out of double quotes', () => {
    expect(extractQuotedName('delete skill "My Skill" please')).toBe('My Skill');
  });

  it('reads a name out of single quotes and backticks', () => {
    expect(extractQuotedName("create skill 'My Skill'")).toBe('My Skill');
    expect(extractQuotedName('create skill `My Skill`')).toBe('My Skill');
  });

  it('trims the captured name', () => {
    expect(extractQuotedName('delete "  padded  "')).toBe('padded');
  });

  it('returns null when there is nothing quoted', () => {
    expect(extractQuotedName('delete skill Summarise')).toBeNull();
    expect(extractQuotedName('')).toBeNull();
  });

  it('returns null for an empty pair of quotes', () => {
    // `+` requires at least one character, so `""` is not a name.
    expect(extractQuotedName('delete skill ""')).toBeNull();
  });

  it('takes the first quoted run when there are several', () => {
    expect(extractQuotedName('rename "First" to "Second"')).toBe('First');
  });
});

describe('chunkTextForStream', () => {
  it('returns nothing for empty input', () => {
    expect(chunkTextForStream('')).toEqual([]);
  });

  it('splits into fixed-size chunks', () => {
    expect(chunkTextForStream('abcdefghijkl', 4)).toEqual(['abcd', 'efgh', 'ijkl']);
  });

  it('keeps the remainder as a short final chunk', () => {
    expect(chunkTextForStream('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('defaults to 12 characters', () => {
    expect(chunkTextForStream('abcdefghijklm')).toEqual(['abcdefghijkl', 'm']);
  });

  it('returns the whole string when it is shorter than one chunk', () => {
    expect(chunkTextForStream('abc', 12)).toEqual(['abc']);
  });

  it('rejoins to the original text', () => {
    // The stream is reassembled by the client, so this is the property that
    // actually matters.
    const text = 'The quick brown fox jumps over the lazy dog. '.repeat(5);
    expect(chunkTextForStream(text, 7).join('')).toBe(text);
  });
});
