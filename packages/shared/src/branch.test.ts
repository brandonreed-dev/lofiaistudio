import { describe, expect, it } from 'vitest';
import { BRANCH_OPERATORS, branchOperatorTakesRight, evaluateBranch } from './branch.js';

describe('evaluateBranch', () => {
  it.each([
    ['equals', 'hello', 'hello', true],
    ['equals', 'hello', 'Hello', false],
    ['not_equals', 'hello', 'world', true],
    ['contains', 'the answer is 42', '42', true],
    ['contains', 'the answer', '42', false],
    ['not_contains', 'the answer', '42', true],
    ['starts_with', 'report.json', 'report', true],
    ['starts_with', 'report.json', 'json', false],
    ['ends_with', 'report.json', '.json', true],
    ['is_empty', '   ', '', true],
    ['is_empty', 'x', '', false],
    ['is_not_empty', 'x', '', true],
    ['is_not_empty', '', '', false],
    ['greater_than', '11', '9', true],
    ['greater_than', '9', '11', false],
    ['less_than', '9', '11', true],
  ] as const)('%s compares %j with %j as %s', (operator, left, right, expected) => {
    expect(evaluateBranch(operator, left, right)).toBe(expected);
  });

  it('treats a non-numeric side of a numeric comparison as false, not true', () => {
    // NaN compares false against everything, which is the safe direction: a branch that cannot tell
    // should not take the "yes" arm.
    expect(evaluateBranch('greater_than', 'lots', '9')).toBe(false);
    expect(evaluateBranch('less_than', 'lots', '9')).toBe(false);
  });

  it('falls back to equals for an operator this build does not know', () => {
    // A stored workflow may name a newer operator; running it as `equals` is predictable, and a throw
    // here would fail a whole run over one node's config.
    expect(evaluateBranch('made_up', 'a', 'a')).toBe(true);
    expect(evaluateBranch('made_up', 'a', 'b')).toBe(false);
  });

  it('knows which operators ignore the right-hand side', () => {
    expect(branchOperatorTakesRight('equals')).toBe(true);
    expect(branchOperatorTakesRight('is_empty')).toBe(false);
    expect(branchOperatorTakesRight('is_not_empty')).toBe(false);
  });

  it('offers every operator the evaluator implements', () => {
    // The editor's select and the runner's switch read this one list; a missing entry is a select
    // option that does nothing.
    expect(BRANCH_OPERATORS).toContain('equals');
    expect(BRANCH_OPERATORS).toHaveLength(10);
  });
});
