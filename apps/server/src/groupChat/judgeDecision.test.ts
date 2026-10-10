import { describe, expect, it } from 'vitest';
import type { GroupChatAgentInfo } from '@lofiaistudio/shared';
import {
  DEFAULT_MAX_ROUNDS,
  DEFAULT_MAX_TURNS,
  MAX_JUDGE_PARSE_FAILURES,
  buildJudgeDecisionPrompt,
  clampMaxRounds,
  clampMaxTurns,
  extractFirstJsonObject,
  fallbackDecision,
  parseJudgeDirective,
  resolveJuryAgent,
  stripJudgeDirective,
  type JudgeDecisionContext,
} from './judgeDecision.js';

function agent(id: string, name: string, role: string): GroupChatAgentInfo {
  return {
    id,
    name,
    role,
    model: 'llama3',
    avatar: name[0]!,
    colorA: '#111',
    colorB: '#222',
    skillIds: [],
    workflowIds: [],
    capabilities: {
      skillRead: false,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: false,
      projectWrite: false,
    },
  };
}

const judge = agent('judge-1', 'Nova', 'project manager');
const design = agent('design-1', 'Pixel', 'designer');
const dev = agent('dev-1', 'Kernel', 'developer');

function ctx(overrides: Partial<JudgeDecisionContext> = {}): JudgeDecisionContext {
  return {
    judge,
    jury: [design, dev],
    round: 1,
    maxRounds: 3,
    turnIndex: 0,
    maxTurns: 12,
    lastSpeakerId: null,
    systemPrompt: '',
    ...overrides,
  };
}

describe('judgeDecision prompt', () => {
  it('lists the jury with ids and roles and states the required directive format', () => {
    const { system, user } = buildJudgeDecisionPrompt(ctx(), 'User: build the settings screen');

    expect(system).toContain('You are Nova');
    expect(system).toContain('id="design-1"');
    expect(system).toContain('id="dev-1"');
    expect(system).toContain('Pixel — designer');
    expect(system).toContain('"action":"speak"');
    expect(system).toContain('"action":"stop"');
    // The Judge must never be offered itself.
    expect(system).not.toContain('id="judge-1"');
    expect(user).toContain('User: build the settings screen');
    expect(user).toContain('Review cycle 1 of 3');
    expect(user).toContain('Messages used: 0 of 12');
  });

  it('includes room instructions and the last speaker when present', () => {
    const { user } = buildJudgeDecisionPrompt(
      ctx({ systemPrompt: 'Ship the MVP.', lastSpeakerId: 'design-1', turnIndex: 4 }),
      'history',
    );

    expect(user).toContain('Room instructions:');
    expect(user).toContain('Ship the MVP.');
    expect(user).toContain('Last speaker: Pixel');
    expect(user).toContain('Messages used: 4 of 12 (8 left)');
  });

  it('falls back to a placeholder transcript when there is no history yet', () => {
    const { user } = buildJudgeDecisionPrompt(ctx(), '');
    expect(user).toContain('(the user has just sent the opening message)');
  });
});

describe('clamps', () => {
  it('clamps rounds to 1..10 and turns to 1..50 with sane defaults', () => {
    expect(clampMaxRounds(0)).toBe(1);
    expect(clampMaxRounds(99)).toBe(10);
    expect(clampMaxRounds('nope')).toBe(DEFAULT_MAX_ROUNDS);
    expect(clampMaxTurns(0)).toBe(1);
    expect(clampMaxTurns(999)).toBe(50);
    expect(clampMaxTurns(undefined)).toBe(DEFAULT_MAX_TURNS);
    expect(MAX_JUDGE_PARSE_FAILURES).toBeGreaterThan(0);
  });
});

describe('parseJudgeDirective', () => {
  it('parses a clean directive and resolves the jury id', () => {
    const raw =
      '{"action":"speak","agentId":"design-1","reason":"needs mockups","instruction":"Wireframe it"}\nStarting with design.';
    const decision = parseJudgeDirective(raw, ctx());

    expect(decision).toEqual({
      action: 'speak',
      agentId: 'design-1',
      reason: 'needs mockups',
      instruction: 'Wireframe it',
      parsed: true,
    });
  });

  it('parses a fenced directive embedded in prose', () => {
    const raw = 'Here is my call.\n```json\n{"action": "speak", "next": "dev-1"}\n```\nKernel, take it away.';
    const decision = parseJudgeDirective(raw, ctx());

    expect(decision?.agentId).toBe('dev-1');
    expect(decision?.parsed).toBe(true);
  });

  it('accepts an agent name instead of an id', () => {
    const raw = '{"action":"speak","agent":"Kernel","reason":"backend work"}';
    expect(parseJudgeDirective(raw, ctx())?.agentId).toBe('dev-1');
  });

  it('rejects the judge itself and agents outside the jury', () => {
    expect(parseJudgeDirective('{"action":"speak","agentId":"judge-1"}', ctx())).toBeNull();
    expect(parseJudgeDirective('{"action":"speak","agentId":"ghost"}', ctx())).toBeNull();
  });

  it('treats stop variants as a stop with no target', () => {
    const stopJson = parseJudgeDirective('{"action":"stop","reason":"all done"}\nDone.', ctx());
    expect(stopJson).toMatchObject({ action: 'stop', agentId: null, reason: 'all done', parsed: true });

    const stopShortcut = parseJudgeDirective('{"next":"stop"}', ctx());
    expect(stopShortcut?.action).toBe('stop');

    const stopPlain = parseJudgeDirective('STOP\nNothing further is needed.', ctx());
    expect(stopPlain?.action).toBe('stop');
  });

  it('returns null for unparseable output', () => {
    expect(parseJudgeDirective('I think Pixel should go next.', ctx())).toBeNull();
    expect(parseJudgeDirective('{not json at all', ctx())).toBeNull();
    expect(parseJudgeDirective('{"action":"speak"}', ctx())).toBeNull();
  });
});

describe('stripJudgeDirective', () => {
  it('removes the directive and fences but keeps the visible message', () => {
    const raw = '{"action":"speak","agentId":"design-1"}\n```json\n{}\n```\n\nHere is the plan: start with design.';
    const visible = stripJudgeDirective(raw);

    expect(visible).not.toContain('agentId');
    expect(visible).not.toContain('```');
    expect(visible).toContain('Here is the plan: start with design.');
  });

  it('returns an empty string when the model only emitted the directive', () => {
    expect(stripJudgeDirective('{"action":"stop","reason":"done"}')).toBe('');
  });
});

describe('resolveJuryAgent / fallbackDecision', () => {
  it('matches ids case-insensitively and rejects the judge', () => {
    expect(resolveJuryAgent('DESIGN-1', ctx())?.id).toBe('design-1');
    expect(resolveJuryAgent('judge-1', ctx())).toBeNull();
    expect(resolveJuryAgent(null, ctx())).toBeNull();
  });

  it('picks roster order while skipping the last speaker', () => {
    expect(fallbackDecision(ctx({ lastSpeakerId: 'design-1' })).agentId).toBe('dev-1');
    expect(fallbackDecision(ctx({ lastSpeakerId: 'dev-1' })).agentId).toBe('design-1');
    // Single-member jury: only the last speaker is available → still call them.
    const solo = fallbackDecision(ctx({ jury: [design], lastSpeakerId: 'design-1' }));
    expect(solo.agentId).toBe('design-1');
    expect(solo.parsed).toBe(false);
  });

  it('stops when the jury is empty', () => {
    const decision = fallbackDecision(ctx({ jury: [judge] }));
    expect(decision.action).toBe('stop');
    expect(decision.agentId).toBeNull();
  });
});

describe('extractFirstJsonObject', () => {
  it('ignores braces inside strings and returns the first balanced object', () => {
    const text = 'prefix {"a":"{}","b":{"c":1}} suffix';
    expect(extractFirstJsonObject(text)).toBe('{"a":"{}","b":{"c":1}}');
    expect(extractFirstJsonObject('no braces here')).toBeNull();
  });
});
