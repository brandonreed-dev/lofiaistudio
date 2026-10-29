/**
 * What a `logic.branch` node can compare, and how.
 *
 * Shared rather than server-only because the editor's operator `select` and the runner's `switch` must
 * be the same list — a select that offers an operator nothing implements is the quietest possible bug.
 */

/** Operators a `logic.branch` can compare with, in the order the editor offers them. */
export const BRANCH_OPERATORS = [
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'starts_with',
  'ends_with',
  'is_empty',
  'is_not_empty',
  'greater_than',
  'less_than',
] as const;

export type BranchOperator = (typeof BRANCH_OPERATORS)[number];

/** Operators that ignore their right-hand side, so the editor can hide that field. */
export function branchOperatorTakesRight(operator: string): boolean {
  return operator !== 'is_empty' && operator !== 'is_not_empty';
}

/**
 * A branch comparison, deliberately **not** JavaScript.
 *
 * The editor used to say "Condition (JS expression)", which the runner could only honour by evaluating
 * user-supplied code inside the server process — the same unsandboxed-execution decision the Code
 * panel's `▶ Run` is waiting on. So the node compares two rendered strings instead, and the editor asks
 * for exactly that. `greater_than` / `less_than` coerce with `Number`, which means a non-numeric side
 * compares as `NaN` and is **false** rather than silently true.
 */
export function evaluateBranch(operator: string, left: string, right: string): boolean {
  switch (operator) {
    case 'not_equals':
      return left !== right;
    case 'contains':
      return left.includes(right);
    case 'not_contains':
      return !left.includes(right);
    case 'starts_with':
      return left.startsWith(right);
    case 'ends_with':
      return left.endsWith(right);
    case 'is_empty':
      return left.trim() === '';
    case 'is_not_empty':
      return left.trim() !== '';
    case 'greater_than':
      return Number(left) > Number(right);
    case 'less_than':
      return Number(left) < Number(right);
    case 'equals':
    default:
      // An unknown operator behaves as `equals` rather than throwing: a stored workflow that names
      // something this build does not implement still runs, on the most predictable comparison.
      return left === right;
  }
}
