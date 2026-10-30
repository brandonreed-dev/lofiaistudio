import { describe, expect, it } from 'vitest';
import { toolApprovalActivityEvent, toolApprovalActivityType } from './toolApprovalActivity.js';

/**
 * Tests for the approval → activity mapper.
 *
 * The row is the audit trail of "the Studio asked before it acted", so what is pinned is that each
 * outcome has its own wording and tone, that a skip is not dressed as a failure, and that nothing a call
 * was given can reach this log.
 */

describe('toolApprovalActivity', () => {
  const record = {
    agentId: 'agent-1',
    agentName: 'Scout',
    toolName: 's_board',
    kind: 'studio' as const,
    reason: '“Board task” — Add a card.',
  };

  it('names the outcome, so the panel can label `agent.approval.*`', () => {
    expect(toolApprovalActivityType('requested')).toBe('agent.approval.requested');
    expect(toolApprovalActivityType('granted')).toBe('agent.approval.granted');
    expect(toolApprovalActivityType('skipped')).toBe('agent.approval.skipped');
  });

  it('describes each outcome in one sentence, attributed to the agent', () => {
    expect(toolApprovalActivityEvent({ ...record, outcome: 'requested' })).toMatchObject({
      type: 'agent.approval.requested',
      title: 'tool approval requested',
      message: 'Scout needs approval: “Board task” — Add a card.',
      tone: 'amber',
      status: 'warning',
      entityType: 'agents',
      entityId: 'agent-1',
    });

    expect(toolApprovalActivityEvent({ ...record, outcome: 'granted' })).toMatchObject({
      message: 'Scout was allowed to continue: “Board task” — Add a card.',
      tone: 'green',
      status: 'success',
    });

    // A skip reads as a warning rather than an error: nothing failed, and nothing happened.
    expect(toolApprovalActivityEvent({ ...record, outcome: 'skipped', reason: 'No answer in time.' })).toMatchObject({
      message: 'Scout skipped a held call: No answer in time.',
      tone: 'amber',
      status: 'warning',
    });
  });

  it('keeps the tool and its family as data, not in the sentence', () => {
    // `_mgmt_skill_delete` is not a sentence, and a reader scans the message.
    expect(toolApprovalActivityEvent({ ...record, outcome: 'requested' }).attributes).toEqual({
      toolName: 's_board',
      kind: 'studio',
    });
  });

  it('carries the session when there is one, and never a key set to undefined', () => {
    const withSession = toolApprovalActivityEvent({ ...record, outcome: 'requested', sessionId: 's1' });
    expect(withSession.sessionId).toBe('s1');

    const without = toolApprovalActivityEvent({ ...record, outcome: 'requested' });
    expect(without).not.toHaveProperty('sessionId');
  });

  it('has no field a call’s arguments could travel in', () => {
    const event = toolApprovalActivityEvent({ ...record, outcome: 'granted' });
    const serialized = JSON.stringify(event);

    // The only structured extra is the tool's name and family; a mailbox body cannot hide in here.
    expect(Object.keys(event)).not.toContain('arguments');
    expect(serialized).not.toContain('secret');
  });
});
