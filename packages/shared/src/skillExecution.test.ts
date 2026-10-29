import { describe, expect, it } from 'vitest';
import { executesSkill, isSkillExecutionType, SKILL_EXECUTION_TYPES } from './skillExecution.js';

/**
 * The execution-type vocabulary.
 *
 * Small on purpose: the union is the only thing the validator, the editor and the executor
 * registry agree on, so the *order* and the "does it run?" question are worth pinning rather
 * than leaving to whichever caller happens to read them.
 */

describe('SKILL_EXECUTION_TYPES', () => {
  it('offers the three executable kinds before the one that does not run', () => {
    expect(SKILL_EXECUTION_TYPES).toEqual(['http', 'workflow', 'studio', 'internal']);
  });

  it('has no duplicates, so a select cannot render the same kind twice', () => {
    expect(new Set(SKILL_EXECUTION_TYPES).size).toBe(SKILL_EXECUTION_TYPES.length);
  });
});

describe('isSkillExecutionType', () => {
  it('accepts every stored kind', () => {
    for (const type of SKILL_EXECUTION_TYPES) expect(isSkillExecutionType(type)).toBe(true);
  });

  it('refuses an unknown string, a non-string and a prototype key', () => {
    expect(isSkillExecutionType('grpc')).toBe(false);
    expect(isSkillExecutionType(undefined)).toBe(false);
    // `in` would accept this; the array lookup does not.
    expect(isSkillExecutionType('toString')).toBe(false);
  });
});

describe('executesSkill', () => {
  it('counts the three real executors', () => {
    expect(executesSkill('http')).toBe(true);
    expect(executesSkill('workflow')).toBe(true);
    expect(executesSkill('studio')).toBe(true);
  });

  it('does not count an internal skill, an absent type, or nothing at all', () => {
    // "Enabled" and "will it do anything" are different questions: an internal skill is
    // enabled and still records only a skip.
    expect(executesSkill('internal')).toBe(false);
    expect(executesSkill(undefined)).toBe(false);
  });
});
