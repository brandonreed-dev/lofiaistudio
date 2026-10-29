import { describe, expect, it } from 'vitest';
import { isWorkflowNodeType, WORKFLOW_NODE_TYPES } from './workflowNodes.js';

/**
 * The runtime node-type list.
 *
 * Its totality is a type-level property (a `Record<WorkflowNodeType, true>`), so what is worth
 * pinning here is the behaviour the two readers rely on: that the list is unique, stable, and that
 * the guard refuses a string that merely looks like a node type.
 */
describe('WORKFLOW_NODE_TYPES', () => {
  it('lists every node type once', () => {
    expect(new Set(WORKFLOW_NODE_TYPES).size).toBe(WORKFLOW_NODE_TYPES.length);
  });

  it('covers the types a default workflow is most likely to use', () => {
    // A spot-check rather than a count: a count ages badly, and the `Record` already proves the
    // union is fully covered at compile time.
    for (const type of ['trigger.manual', 'trigger.schedule', 'model.text', 'skill', 'output.note']) {
      expect(WORKFLOW_NODE_TYPES).toContain(type);
    }
  });

  it('agrees with the guard for every entry', () => {
    for (const type of WORKFLOW_NODE_TYPES) expect(isWorkflowNodeType(type)).toBe(true);
  });
});

describe('isWorkflowNodeType', () => {
  it('refuses an unknown type, a near-miss and a non-string', () => {
    expect(isWorkflowNodeType('model.hologram')).toBe(false);
    expect(isWorkflowNodeType('model.text ')).toBe(false);
    expect(isWorkflowNodeType(undefined)).toBe(false);
    expect(isWorkflowNodeType(42)).toBe(false);
    // `in`-style checks accept these; the `Set` does not.
    expect(isWorkflowNodeType('toString')).toBe(false);
  });
});
