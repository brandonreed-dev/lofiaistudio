import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const configDir = mkdtempSync(join(tmpdir(), 'lofi-groupchat-test-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;

// The orchestrator touches the agent-tools layer only for tool-capable
// agents; stub it so the plain-chat path is exercised deterministically.
vi.mock('./agentChatTools', () => ({
  loadEnabledAgentSkills: vi.fn(() => []),
  loadEnabledAgentWorkflows: vi.fn(() => []),
  runAgentToolChat: vi.fn(),
}));

import { GroupChatOrchestrator } from './groupChatOrchestrator.js';
import type { GroupChatAgentInfo, GroupChatMessage } from '@lofiaistudio/shared';

interface SentEvent { type: string; payload: Record<string, unknown> }

function makeAgents(): GroupChatAgentInfo[] {
  return ['alpha', 'beta'].map((id, i) => ({
    id,
    name: id === 'alpha' ? 'Alpha' : 'Beta',
    role: 'writer',
    model: 'llama3',
    avatar: id[0].toUpperCase(),
    colorA: `#${i}00`,
    colorB: `#${i}11`,
    skillIds: [],
    workflowIds: [],
    capabilities: {
      skillRead: false, skillCreate: false, skillUpdate: false, skillDelete: false,
      projectRead: false, projectWrite: false,
    },
  }));
}

function makeOrchestrator(agents: GroupChatAgentInfo[], opts?: { agentOrder?: string[]; rounds?: number }) {
  const sent: SentEvent[] = [];
  const ws = { send: (raw: string) => sent.push(JSON.parse(raw)) } as never;
  // Fake adapter: streams two tokens then resolves with the final content.
  const adapter = {
    isConnected: () => true,
    chat: vi.fn(async (
      _modelId: string,
      _messages: unknown,
      _params: unknown,
      onToken: (token: string) => void
    ) => {
      onToken(`${_modelId}-tok1 `);
      onToken(`${_modelId}-tok2`);
      return `FINAL from ${_modelId}`;
    }),
  };
  const orchestrator = new GroupChatOrchestrator({
    adapter: adapter as never,
    ws,
    roomId: 'room-1',
    messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date() }],
    agents,
    agentOrder: opts?.agentOrder ?? ['alpha', 'beta'],
    rounds: opts?.rounds ?? 2,
    systemPrompt: '',
    contextWindowSize: 40,
  });
  return { orchestrator, sent, adapter };
}

describe('GroupChatOrchestrator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs every agent round in order and emits turn/token/finished events with message ids', async () => {
    const { orchestrator, sent, adapter } = makeOrchestrator(makeAgents());

    const finalMessages = await orchestrator.run();

    // 2 agents × 2 rounds = 4 turns → 4 turn events + tokens + 1 finished.
    const turnEvents = sent.filter((e) => e.type === 'group_turn');
    expect(turnEvents).toHaveLength(8); // started + completed per turn
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);

    // Turn events alternate started/completed and always carry a messageId.
    for (let i = 0; i < turnEvents.length; i += 2) {
      expect(turnEvents[i].payload.status).toBe('started');
      expect(turnEvents[i + 1].payload.status).toBe('completed');
      expect(turnEvents[i].payload.messageId).toBeTruthy();
      expect(turnEvents[i + 1].payload.messageId).toBe(turnEvents[i].payload.messageId);
      // Completed events carry the final content.
      expect(typeof turnEvents[i + 1].payload.content).toBe('string');
    }

    // Round/turn bookkeeping.
    expect(turnEvents[0].payload.round).toBe(1);
    expect(turnEvents[0].payload.agentName).toBe('Alpha');
    expect(turnEvents[2].payload.agentName).toBe('Beta');
    expect(turnEvents[4].payload.round).toBe(2);

    // 4 streamed turns → 8 tokens, each tagged with the current turn's id.
    const tokenEvents = sent.filter((e) => e.type === 'group_token');
    expect(tokenEvents).toHaveLength(8);
    for (let i = 0; i < tokenEvents.length; i++) {
      expect(tokenEvents[i].payload.messageId).toBe(turnEvents[i].payload.messageId);
      expect(String(tokenEvents[i].payload.token)).toContain('-tok');
    }

    // Adapter received one chat call per turn.
    expect(adapter.chat).toHaveBeenCalledTimes(4);

    // Final history: the user message plus one committed message per turn.
    const final = finalMessages as GroupChatMessage[];
    expect(final).toHaveLength(5);
    expect(final[0]).toMatchObject({ id: 'u1', role: 'user' });
    for (let i = 1; i < final.length; i++) {
      expect(final[i].role).toBe('assistant');
      expect(final[i].content).toContain('FINAL');
      // Server-minted ids match what was announced in the turn events.
      expect(final[i].id).toBeTruthy();
    }
    // The ids the client received during streaming are the same ids that
    // land in the final message list.
    const turnMessageIds = turnEvents
      .filter((e) => e.payload.status === 'started')
      .map((e) => e.payload.messageId);
    expect(final.slice(1).map((m) => m.id)).toEqual(turnMessageIds);
  });

  it('honors a custom agent order', async () => {
    const { orchestrator, sent } = makeOrchestrator(makeAgents(), { agentOrder: ['beta', 'alpha'], rounds: 1 });

    await orchestrator.run();

    const turnEvents = sent.filter((e) => e.type === 'group_turn');
    expect(turnEvents[0].payload.agentId).toBe('beta');
    expect(turnEvents[2].payload.agentId).toBe('alpha');
  });

  it('skips unknown agents in the turn order without failing', async () => {
    const { orchestrator, sent } = makeOrchestrator(makeAgents(), { agentOrder: ['ghost', 'alpha'], rounds: 1 });

    await orchestrator.run();

    const turnEvents = sent.filter((e) => e.type === 'group_turn');
    expect(turnEvents).toHaveLength(2); // only alpha's started/completed
    expect(turnEvents[0].payload.agentId).toBe('alpha');
  });
});
