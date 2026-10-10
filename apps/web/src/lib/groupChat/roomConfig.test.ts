import { describe, expect, it } from 'vitest';
import type { GroupChatAgentInfo, GroupChatRoom } from '@lofiaistudio/shared';
import { DEFAULT_MAX_ROUNDS, DEFAULT_MAX_TURNS } from '@lofiaistudio/shared';
import {
  buildOrchestrationRequest,
  buildTurnProgressText,
  configForDraft,
  resolveRoomConfig,
  rosterForDraft,
  validateRoomDraft,
  type RoomDraft,
} from './roomConfig';

function room(overrides: Partial<GroupChatRoom> = {}): GroupChatRoom {
  return {
    id: 'room-1',
    name: 'Room',
    description: '',
    agentIds: ['judge-1', 'design-1', 'dev-1'],
    messages: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    systemPrompt: '',
    ...overrides,
  };
}

function agentInfo(id: string, name: string): GroupChatAgentInfo {
  return {
    id,
    name,
    role: 'role',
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

function draft(overrides: Partial<RoomDraft> = {}): RoomDraft {
  return {
    name: 'War room',
    description: '',
    mode: 'round-robin',
    agentIds: ['a1', 'a2'],
    judgeAgentId: null,
    juryAgentIds: [],
    maxRounds: DEFAULT_MAX_ROUNDS,
    maxTurns: DEFAULT_MAX_TURNS,
    ...overrides,
  };
}

describe('resolveRoomConfig', () => {
  it('treats rooms without a mode as legacy round-robin', () => {
    const config = resolveRoomConfig(room());
    expect(config).toEqual({
      mode: 'round-robin',
      judgeAgentId: null,
      juryAgentIds: [],
      maxRounds: DEFAULT_MAX_ROUNDS,
      maxTurns: DEFAULT_MAX_TURNS,
    });
  });

  it('resolves a judge-jury room and drops a jury that is not on the roster', () => {
    const config = resolveRoomConfig(
      room({
        mode: 'judge-jury',
        judgeAgentId: 'design-1',
        juryAgentIds: ['design-1', 'dev-1', 'ghost'],
        maxRounds: 99,
        maxTurns: 0,
      }),
    );

    expect(config.mode).toBe('judge-jury');
    expect(config.judgeAgentId).toBe('design-1');
    // The Judge itself and agents outside the roster are removed from the jury.
    expect(config.juryAgentIds).toEqual(['dev-1']);
    // Budgets are clamped to the shared limits.
    expect(config.maxRounds).toBe(10);
    expect(config.maxTurns).toBe(1);
  });

  it('drops a judge that is no longer on the roster', () => {
    const config = resolveRoomConfig(room({ mode: 'judge-jury', judgeAgentId: 'gone-1' }));
    expect(config.judgeAgentId).toBeNull();
  });
});

describe('validateRoomDraft / rosterForDraft / configForDraft', () => {
  it('requires a name and an agent for round-robin', () => {
    expect(validateRoomDraft(draft({ name: '  ' }))).toBe('Room name is required.');
    expect(validateRoomDraft(draft({ agentIds: [] }))).toBe('Select at least one agent.');
    expect(validateRoomDraft(draft())).toBeNull();
  });

  it('requires a judge and at least one juror for judge-jury', () => {
    const base = draft({ mode: 'judge-jury', agentIds: [], judgeAgentId: null, juryAgentIds: [] });
    expect(validateRoomDraft(base)).toBe('Select a Judge agent.');
    expect(validateRoomDraft({ ...base, judgeAgentId: 'j1' })).toBe('Select at least one jury agent.');
    expect(validateRoomDraft({ ...base, judgeAgentId: 'j1', juryAgentIds: ['j1'] })).toBe(
      'Select at least one jury agent.',
    );
    expect(validateRoomDraft({ ...base, judgeAgentId: 'j1', juryAgentIds: ['d1', 'dev1'] })).toBeNull();
  });

  it('builds the roster and the persisted config for each mode', () => {
    const judgeJury = draft({
      mode: 'judge-jury',
      agentIds: [],
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1', 'judge-1'],
    });

    expect(rosterForDraft(judgeJury)).toEqual(['judge-1', 'design-1']);
    expect(configForDraft(judgeJury)).toEqual({
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1'],
      maxRounds: DEFAULT_MAX_ROUNDS,
      maxTurns: DEFAULT_MAX_TURNS,
    });

    const roundRobin = draft({ agentIds: ['a1'], judgeAgentId: null, juryAgentIds: [] });
    expect(rosterForDraft(roundRobin)).toEqual(['a1']);
    expect(configForDraft(roundRobin)).toEqual({ mode: 'round-robin' });
  });
});

describe('buildOrchestrationRequest', () => {
  const agents = [agentInfo('judge-1', 'Nova'), agentInfo('design-1', 'Pixel'), agentInfo('dev-1', 'Kernel')];

  it('sends the legacy round-robin payload for legacy rooms', () => {
    const payload = buildOrchestrationRequest(room(), agents, 2);

    expect(payload).toMatchObject({
      roomId: 'room-1',
      mode: 'round-robin',
      agentOrder: ['judge-1', 'design-1', 'dev-1'],
      rounds: 2,
    });
    expect(payload.judgeAgentId).toBeUndefined();
    expect(payload.maxTurns).toBeUndefined();
  });

  it('prefers the saved turn order for round-robin', () => {
    const payload = buildOrchestrationRequest(room({ turnOrder: ['dev-1', 'design-1'] }), agents, 3);
    expect(payload.agentOrder).toEqual(['dev-1', 'design-1']);
  });

  it('sends the jury roster and clamped budgets for judge-jury rooms', () => {
    const payload = buildOrchestrationRequest(
      room({
        mode: 'judge-jury',
        judgeAgentId: 'judge-1',
        juryAgentIds: ['design-1', 'dev-1'],
        maxRounds: 7,
        maxTurns: 9,
      }),
      agents,
      2,
    );

    expect(payload).toMatchObject({
      mode: 'judge-jury',
      agentOrder: ['design-1', 'dev-1'],
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1', 'dev-1'],
      maxRounds: 7,
      maxTurns: 9,
    });
    expect(payload.rounds).toBeUndefined();
  });

  it('degrades to round-robin when a judge-jury room is missing its judge or jury', () => {
    const payload = buildOrchestrationRequest(
      room({ mode: 'judge-jury', judgeAgentId: 'judge-1', juryAgentIds: [] }),
      agents,
      2,
    );

    expect(payload.mode).toBe('round-robin');
    expect(payload.rounds).toBe(2);
  });
});

describe('buildTurnProgressText', () => {
  it('keeps the legacy round-robin wording', () => {
    expect(buildTurnProgressText({ mode: 'round-robin', round: 2, totalRounds: 3, turnIndex: 1, totalAgents: 4 })).toBe(
      'Round 2 of 3 • 2 of 4',
    );
  });

  it('describes the judge-jury cycle, including the Judge decision', () => {
    expect(
      buildTurnProgressText({
        mode: 'judge-jury',
        round: 2,
        totalRounds: 3,
        turnIndex: 4,
        totalAgents: 2,
        maxTurns: 12,
      }),
    ).toBe('Round 2/3 • Turn 5/12');

    expect(
      buildTurnProgressText({
        mode: 'judge-jury',
        round: 2,
        totalRounds: 3,
        turnIndex: 4,
        totalAgents: 2,
        maxTurns: 12,
        decidedAgentName: 'Pixel',
        decisionReason: 'needs wireframes',
      }),
    ).toBe('Round 2/3 • Turn 5/12 • Judge → Pixel: needs wireframes');
  });
});
