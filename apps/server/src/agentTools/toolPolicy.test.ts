import { describe, expect, it } from 'vitest';
import type { Skill } from '@lofiaistudio/shared';
import { MGMT_PROJECT_ADD_NODE, MGMT_PROJECT_READ, MGMT_SKILL_CREATE, MGMT_SKILL_READ } from './constants.js';
import { decideToolCall } from './toolPolicy.js';

/**
 * Tests for the gate's rule.
 *
 * This is the file that has to be right: every other part of the approval path (the broker, the frames,
 * the card, the activity rows) is machinery around one boolean, and if the boolean is wrong the Studio is
 * either unsafe or unusable. So the table is exhaustive — one row per family, plus the arms that make
 * each family *not* a write.
 */
function skill(overrides: Partial<Skill> = {}): Skill {
  return { id: 'skill-1', name: 'Fetch', category: 'Text', description: '', cost: 'Free', enabled: true, ...overrides };
}

describe('decideToolCall — management tools', () => {
  it('holds a mutation, and says which family it touches', () => {
    expect(decideToolCall({ name: MGMT_SKILL_CREATE, isManagementTool: true })).toMatchObject({
      requiresApproval: true,
      kind: 'studio',
    });
    expect(decideToolCall({ name: MGMT_PROJECT_ADD_NODE, isManagementTool: true }).reason).toContain('node graph');
    expect(decideToolCall({ name: MGMT_SKILL_CREATE, isManagementTool: true }).reason).toContain('skills');
  });

  it('lets a read through', () => {
    expect(decideToolCall({ name: MGMT_SKILL_READ, isManagementTool: true })).toMatchObject({
      requiresApproval: false,
    });
    expect(decideToolCall({ name: MGMT_PROJECT_READ, isManagementTool: true }).requiresApproval).toBe(false);
  });
});

describe('decideToolCall — workflow tools', () => {
  it('always holds: a graph can do anything, and the row says nothing about which nodes it has', () => {
    expect(decideToolCall({ name: 'w_wf_1', runsWorkflow: true })).toMatchObject({
      requiresApproval: true,
      kind: 'workflow',
    });
  });
});

describe('decideToolCall — skills', () => {
  it('holds a studio operation the table marks as writing', () => {
    const decision = decideToolCall({
      name: 's_board',
      skill: skill({ name: 'Board task', executionType: 'studio', operation: 'board.create_task' }),
    });

    expect(decision).toMatchObject({ requiresApproval: true, kind: 'studio' });
    // The card quotes the operation's own summary rather than a second description of it.
    expect(decision.reason).toContain('Board task');
    expect(decision.reason).toContain('Add a card to the task board');
  });

  it('lets a read-only studio operation through', () => {
    expect(
      decideToolCall({ name: 's_mail', skill: skill({ executionType: 'studio', operation: 'inbox.recent' }) }),
    ).toMatchObject({ requiresApproval: false, kind: 'studio' });
  });

  it('does not ask about a studio skill with no operation — nothing would run', () => {
    expect(decideToolCall({ name: 's_x', skill: skill({ executionType: 'studio' }) }).requiresApproval).toBe(false);
  });

  it('holds a workflow skill', () => {
    expect(
      decideToolCall({ name: 's_wf', skill: skill({ name: 'Digest', executionType: 'workflow', workflowId: 'wf-1' }) }),
    ).toMatchObject({ requiresApproval: true, kind: 'workflow' });
  });

  it('holds every HTTP skill but a declared GET, because the executor defaults to POST', () => {
    const http = (method?: 'GET' | 'POST') =>
      decideToolCall({
        name: 's_x',
        skill: skill({ name: 'Mail', executionType: 'http', ...(method ? { method } : {}) }),
      });

    expect(http('GET')).toMatchObject({ requiresApproval: false, kind: 'skill' });
    expect(http('POST')).toMatchObject({ requiresApproval: true, kind: 'skill' });
    // An absent method is a POST (`httpSkillExecutor`), so absent must be held, not waved through.
    expect(http().requiresApproval).toBe(true);
  });

  it('does not ask about a skill that executes nothing', () => {
    expect(decideToolCall({ name: 's_x', skill: skill({ executionType: 'internal' }) }).requiresApproval).toBe(false);
    expect(decideToolCall({ name: 's_x', skill: skill() }).requiresApproval).toBe(false);
  });
});

describe('decideToolCall — nothing resolved', () => {
  it('does not ask about a tool nothing can run, since nothing will run', () => {
    const decision = decideToolCall({ name: 'nope' });

    expect(decision.requiresApproval).toBe(false);
    expect(decision.reason).toContain('Not a tool');
  });

  it('answers every input shape, so a caller never branches on undefined', () => {
    for (const subject of [{ name: 'a' }, { name: 'b', skill: undefined }, { name: 'c', runsWorkflow: false }]) {
      expect(typeof decideToolCall(subject).reason).toBe('string');
      expect(typeof decideToolCall(subject).requiresApproval).toBe('boolean');
    }
  });
});

describe('decideToolCall — Craft tools', () => {
  it('lets a tool that declares itself read-only through', () => {
    const decision = decideToolCall({
      name: 'c_photocraft_doc_inspect',
      craftTool: { name: 'doc_inspect', annotations: { readOnlyHint: true } },
    });

    expect(decision).toMatchObject({ requiresApproval: false, kind: 'craft' });
    expect(decision.reason).toContain('only reads');
  });

  it('holds a tool whose annotations say it changes something', () => {
    const decision = decideToolCall({
      name: 'c_photocraft_command_run',
      craftTool: { name: 'command_run', title: 'Command run', annotations: { readOnlyHint: false } },
    });

    expect(decision).toMatchObject({ requiresApproval: true, kind: 'craft' });
    // The card names the action, and the name is the app's own, not the model's.
    expect(decision.reason).toContain('Command run');
  });

  it('holds an unannotated tool: silence is not a promise', () => {
    expect(decideToolCall({ name: 'c_x_y', craftTool: { name: 'y' } }).requiresApproval).toBe(true);
    expect(decideToolCall({ name: 'c_x_z', craftTool: { name: 'z', annotations: {} } }).requiresApproval).toBe(true);
  });

  it('holds a destructive tool even if it also claims to be read-only', () => {
    const decision = decideToolCall({
      name: 'c_x_y',
      craftTool: { name: 'y', annotations: { readOnlyHint: true, destructiveHint: true } },
    });

    expect(decision.requiresApproval).toBe(true);
  });

  it('is a family of its own, so the card and the activity row can say which', () => {
    expect(decideToolCall({ name: 'c_x_y', craftTool: { name: 'y', annotations: { readOnlyHint: true } } }).kind).toBe(
      'craft',
    );
  });
});
