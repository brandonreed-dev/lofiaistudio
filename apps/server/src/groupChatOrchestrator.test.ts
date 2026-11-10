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

/**
 * The Craft directory, stubbed because a room turn asks it for reading tools.
 *
 * `undefined` by default — the real accessor answers the same way whenever no app holds a session —
 * and a test that wants tools sets `craftAccess.current` for its own turn.
 */
const craftAccess = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock('./services/craft/index.js', () => ({
  craftReadOnlyAccess: () => craftAccess.current,
}));

import { GroupChatOrchestrator } from './groupChatOrchestrator.js';
import { defined, type GroupChatAgentInfo, type GroupChatMessage } from '@lofiaistudio/shared';
import { loadEnabledAgentSkills, runAgentToolChat } from './agentChatTools.js';
import { agentRunRepository } from './services/repositories/index.js';

interface SentEvent {
  type: string;
  payload: Record<string, unknown>;
}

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
      skillRead: false,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: false,
      projectWrite: false,
    },
  }));
}

function makeOrchestrator(agents: GroupChatAgentInfo[], opts?: { agentOrder?: string[]; rounds?: number }) {
  const sent: SentEvent[] = [];
  const ws = { send: (raw: string) => sent.push(JSON.parse(raw)) } as never;
  // Fake adapter: streams two tokens then resolves with the final content.
  const adapter = {
    isConnected: () => true,
    chat: vi.fn(async (_modelId: string, _messages: unknown, _params: unknown, onToken: (token: string) => void) => {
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
    const turnMessageIds = turnEvents.filter((e) => e.payload.status === 'started').map((e) => e.payload.messageId);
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

// ─── Judge & Jury mode ────────────────────────────────────────────────

function makeJudgeAgents(): GroupChatAgentInfo[] {
  return [
    { id: 'judge-1', name: 'Nova', role: 'project manager', model: 'judge-model' },
    { id: 'design-1', name: 'Pixel', role: 'designer', model: 'design-model' },
    { id: 'dev-1', name: 'Kernel', role: 'developer', model: 'dev-model' },
  ].map((a, i) => ({
    ...a,
    avatar: a.name[0]!,
    colorA: `#${i}00`,
    colorB: `#${i}11`,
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
  }));
}

/**
 * Fake adapter for judge-jury: the judge model replays a scripted list of raw
 * replies (last entry repeats); every other model returns plain jury text.
 */
function makeJudgeJury(opts: {
  judgeReplies: string[];
  agents?: GroupChatAgentInfo[];
  agentOrder?: string[];
  judgeAgentId?: string;
  juryAgentIds?: string[];
  maxRounds?: number;
  maxTurns?: number;
}) {
  const sent: SentEvent[] = [];
  const ws = { send: (raw: string) => sent.push(JSON.parse(raw)) } as never;
  let judgeCalls = 0;

  const adapter = {
    isConnected: () => true,
    chat: vi.fn(async (modelId: string, _messages: unknown, _params: unknown, onToken?: (token: string) => void) => {
      if (modelId === 'judge-model') {
        const raw = opts.judgeReplies[Math.min(judgeCalls, opts.judgeReplies.length - 1)] ?? '{"action":"stop"}';
        judgeCalls++;
        // Decisions must never surface as tokens in the room.
        onToken?.('LEAKED-DIRECTIVE');
        return raw;
      }
      onToken?.(`${modelId}-tok `);
      return `JURY ${modelId}`;
    }),
  };

  const orchestrator = new GroupChatOrchestrator({
    adapter: adapter as never,
    ws,
    roomId: 'room-1',
    messages: [{ id: 'u1', role: 'user', content: 'build the settings screen', timestamp: new Date() }],
    agents: opts.agents ?? makeJudgeAgents(),
    agentOrder: opts.agentOrder ?? ['design-1', 'dev-1'],
    rounds: 1,
    systemPrompt: '',
    contextWindowSize: 40,
    mode: 'judge-jury',
    judgeAgentId: opts.judgeAgentId ?? 'judge-1',
    juryAgentIds: opts.juryAgentIds ?? ['design-1', 'dev-1'],
    maxRounds: opts.maxRounds,
    maxTurns: opts.maxTurns,
  });

  return { orchestrator, sent, adapter, judgeCalls: () => judgeCalls };
}

describe('GroupChatOrchestrator (judge-jury)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs plan → jury → review → jury → stop and strips directives from judge messages', async () => {
    const { orchestrator, sent, adapter } = makeJudgeJury({
      judgeReplies: [
        '{"action":"speak","agentId":"design-1","reason":"needs mockups","instruction":"Wireframe it"}\nStarting with design.',
        '{"action":"speak","agentId":"dev-1","reason":"ready to build"}\nDesign looks good, build it.',
        '{"action":"stop","reason":"all done"}\nAll set — shipping the design.',
      ],
      maxRounds: 3,
      maxTurns: 12,
    });

    const final = (await orchestrator.run()) as GroupChatMessage[];

    // u1 + judge plan + design + judge review + dev + judge stop
    expect(final).toHaveLength(6);
    expect(final.map((m) => m.agentId)).toEqual([undefined, 'judge-1', 'design-1', 'judge-1', 'dev-1', 'judge-1']);

    // The machine directive is stripped; only the visible message remains.
    expect(final[1].content).toBe('Starting with design.');
    expect(final[3].content).toBe('Design looks good, build it.');
    expect(final[5].content).toBe('All set — shipping the design.');
    for (const message of final) {
      expect(message.content).not.toContain('agentId');
      expect(message.content).not.toContain('"action"');
    }

    // Jury turns are real agent turns.
    expect(final[2].content).toContain('JURY design-model');
    expect(final[4].content).toContain('JURY dev-model');

    // Judge phases are reported so the UI can label the speaker.
    const judgeTurns = sent.filter((e) => e.type === 'group_turn' && e.payload.agentId === 'judge-1');
    expect(judgeTurns).toHaveLength(6); // 3 judge messages × started/completed
    expect(judgeTurns.every((e) => e.payload.phase === 'judge')).toBe(true);
    const juryTurns = sent.filter((e) => e.type === 'group_turn' && e.payload.phase === 'jury');
    expect(juryTurns).toHaveLength(4); // 2 jury messages × started/completed

    // Decisions are reported without creating chat bubbles.
    const decisions = sent.filter((e) => e.type === 'group_judge_decision');
    expect(decisions.map((d) => d.payload.decidedAgentId)).toEqual(['design-1', 'dev-1', null]);
    expect(decisions[2].payload.action).toBe('stop');

    // No judge directive ever reaches the room as a token.
    const leaked = sent.filter(
      (e) => e.type === 'group_token' && String((e.payload as { token?: string }).token).includes('LEAKED-DIRECTIVE'),
    );
    expect(leaked).toHaveLength(0);

    // 3 judge calls + 2 jury calls.
    expect(adapter.chat).toHaveBeenCalledTimes(5);
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });

  it('stops as soon as the judge says stop', async () => {
    const { orchestrator, sent } = makeJudgeJury({
      judgeReplies: ['{"action":"stop","reason":"nothing to do"}\nNothing to do yet.'],
      maxRounds: 3,
      maxTurns: 12,
    });

    const final = (await orchestrator.run()) as GroupChatMessage[];

    expect(final).toHaveLength(2); // u1 + judge
    expect(final[1].content).toBe('Nothing to do yet.');
    expect(sent.filter((e) => e.type === 'group_turn' && e.payload.phase === 'jury')).toHaveLength(0);
    const decisions = sent.filter((e) => e.type === 'group_judge_decision');
    expect(decisions).toHaveLength(1);
    expect(decisions[0].payload.action).toBe('stop');
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });

  it('enforces maxTurns as a hard cap on total agent messages', async () => {
    const { orchestrator, sent, adapter } = makeJudgeJury({
      judgeReplies: ['{"action":"speak","agentId":"design-1","reason":"keep designing"}'],
      maxRounds: 5,
      maxTurns: 3,
    });

    const final = (await orchestrator.run()) as GroupChatMessage[];

    // judge plan + design = 2 agent messages, then the cap stops the loop.
    expect(final).toHaveLength(4); // u1 + judge + design + judge review
    expect(adapter.chat).toHaveBeenCalledTimes(3);
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });

  it('falls back to roster order when the judge output is unreadable and still terminates', async () => {
    const { orchestrator, sent, judgeCalls } = makeJudgeJury({
      // No directive at all → every judge turn is a parse failure.
      judgeReplies: ['I think Pixel should probably go first, honestly.'],
      maxRounds: 10,
      maxTurns: 20,
    });

    const final = (await orchestrator.run()) as GroupChatMessage[];

    // Deterministic roster order, never stalling: design then dev.
    const speakers = final.filter((m) => m.role === 'assistant').map((m) => m.agentId);
    expect(speakers).toContain('design-1');
    expect(speakers).toContain('dev-1');

    // Gives up after MAX_JUDGE_PARSE_FAILURES + 1 judge turns (plus the summary).
    expect(judgeCalls()).toBeLessThanOrEqual(5);
    expect(final.length).toBeLessThanOrEqual(8);
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });

  it('falls back to round-robin when the judge is missing from the roster', async () => {
    const { orchestrator, sent } = makeJudgeJury({
      judgeReplies: ['{"action":"stop"}'],
      agents: makeAgents(), // alpha/beta only — no judge-1
      judgeAgentId: 'judge-1',
      agentOrder: ['alpha', 'beta'],
      juryAgentIds: ['alpha', 'beta'],
      maxRounds: 2,
      maxTurns: 6,
    });

    const final = (await orchestrator.run()) as GroupChatMessage[];

    expect(final).toHaveLength(3); // u1 + alpha + beta
    expect(sent.filter((e) => e.type === 'group_judge_decision')).toHaveLength(0);
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });

  it('does not start when the client already disconnected', async () => {
    const sent: SentEvent[] = [];
    const ws = { send: (raw: string) => sent.push(JSON.parse(raw)), readyState: 3 } as never;
    const adapter = { isConnected: () => true, chat: vi.fn() };
    const orchestrator = new GroupChatOrchestrator({
      adapter: adapter as never,
      ws,
      roomId: 'room-1',
      messages: [{ id: 'u1', role: 'user', content: 'hi', timestamp: new Date() }],
      agents: makeJudgeAgents(),
      agentOrder: ['design-1', 'dev-1'],
      rounds: 1,
      systemPrompt: '',
      mode: 'judge-jury',
      judgeAgentId: 'judge-1',
      juryAgentIds: ['design-1', 'dev-1'],
      maxRounds: 3,
      maxTurns: 12,
    });

    const final = await orchestrator.run();

    expect(final).toHaveLength(1); // just the user message — nothing was generated
    expect(adapter.chat).not.toHaveBeenCalled();
    expect(sent.filter((e) => e.type === 'group_finished')).toHaveLength(1);
  });
});

/**
 * Parity with Chat: a room is not tied to Ollama.
 *
 * Each turn names its own agent's model, so the room resolves it the same way a chat turn does.
 * `allowTools` travels with the target because the agent tool loop needs Ollama's
 * `chatCompleteRound` — a cloud or llama.cpp turn answers without its skills, and the run row
 * says `toolsEnabled: false` rather than implying the tools ran.
 */
describe('GroupChatOrchestrator — per-turn runtime resolution', () => {
  function fakeChat(content: (modelId: string) => string) {
    return {
      isConnected: () => true,
      chat: vi.fn(async (modelId: string) => content(modelId)),
    };
  }

  function agentFor(id: string, model: string): GroupChatAgentInfo {
    return {
      id,
      name: id,
      role: 'writer',
      model,
      avatar: id[0]?.toUpperCase() ?? 'A',
      colorA: '#111',
      colorB: '#222',
      skillIds: [],
      workflowIds: [],
      capabilities: {},
    } as never;
  }

  function orchestratorFor(
    opts: {
      fallback?: ReturnType<typeof fakeChat>;
      resolveTarget: (
        modelId: string,
      ) => Promise<{ adapter: never; provider: string; allowTools: boolean } | { error: string }>;
    },
    agents: GroupChatAgentInfo[] = [agentFor('alpha', 'cloud-model')],
  ) {
    const sent: SentEvent[] = [];
    const ws = { send: (raw: string) => sent.push(JSON.parse(raw)) } as never;
    const orchestrator = new GroupChatOrchestrator({
      ...defined('adapter', opts.fallback as never),
      ws,
      roomId: 'room-1',
      messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date() }],
      agents,
      agentOrder: agents.map((agent) => agent.id),
      rounds: 1,
      systemPrompt: '',
      resolveTarget: opts.resolveTarget as never,
    });
    return { orchestrator, sent };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs the turn on the runtime the resolver names and records it', async () => {
    const cloud = fakeChat((modelId) => `CLOUD ${modelId}`);
    const { orchestrator } = orchestratorFor({
      // No fallback: the resolver is the only source, which is how the socket layer wires it.
      resolveTarget: async () => ({ adapter: cloud as never, provider: 'openai', allowTools: false }),
    });

    const final = await orchestrator.run();

    expect(cloud.chat).toHaveBeenCalledWith(
      'cloud-model',
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    expect(final.at(-1)?.content).toBe('CLOUD cloud-model');
    const run = agentRunRepository.list().at(-1);
    expect(run).toMatchObject({ agentId: 'alpha', runtime: 'openai', toolsEnabled: false, status: 'completed' });
  });

  it('does not run the tool loop on a runtime that cannot answer a tool round', async () => {
    vi.mocked(loadEnabledAgentSkills).mockReturnValueOnce([{ id: 'sk-1', name: 'A skill' } as never]);
    const llamacpp = fakeChat(() => 'PLAIN');
    const { orchestrator } = orchestratorFor({
      resolveTarget: async () => ({ adapter: llamacpp as never, provider: 'llama-cpp', allowTools: false }),
    });

    const final = await orchestrator.run();

    expect(runAgentToolChat).not.toHaveBeenCalled();
    expect(final.at(-1)?.content).toBe('PLAIN');
    expect(agentRunRepository.list().at(-1)).toMatchObject({ runtime: 'llama-cpp', toolsEnabled: false });
  });

  it('falls back to the connected adapter when the model cannot be resolved', async () => {
    const fallback = fakeChat(() => 'FALLBACK');
    const { orchestrator } = orchestratorFor({
      fallback,
      resolveTarget: async () => ({ error: 'No connected text model found' }),
    });

    const final = await orchestrator.run();

    expect(fallback.chat).toHaveBeenCalled();
    expect(final.at(-1)?.content).toBe('FALLBACK');
  });

  it('reports an unresolvable model on the turn when there is nothing to fall back to', async () => {
    const { orchestrator, sent } = orchestratorFor({
      resolveTarget: async () => ({ error: 'No connected text model found' }),
    });

    const final = await orchestrator.run();

    // The room keeps its shape: a turn that could not run is a failed turn, not a crash.
    expect(final.at(-1)?.content).toContain('[Error: No connected text model found]');
    expect(agentRunRepository.list().at(-1)).toMatchObject({ status: 'failed' });
    expect(sent.filter((event) => event.type === 'group_finished')).toHaveLength(1);
  });
});

describe('GroupChatOrchestrator — Craft tools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    craftAccess.current = undefined;
  });

  /** A room of one agent, with the tool loop reachable (`allowTools: true` and a tool-capable adapter). */
  function roomWithTools() {
    const adapter = {
      isConnected: () => true,
      chat: vi.fn(async () => 'PLAIN'),
      chatCompleteRound: vi.fn(async () => ({ message: { role: 'assistant', content: 'PLAIN' } })),
    };
    const agents = makeAgents();
    const ws = { send: () => undefined } as never;
    const orchestrator = new GroupChatOrchestrator({
      ws,
      roomId: 'room-1',
      messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: new Date() }],
      agents,
      agentOrder: agents.map((agent) => agent.id),
      rounds: 1,
      systemPrompt: '',
      resolveTarget: (async () => ({ adapter, provider: 'ollama', allowTools: true })) as never,
    });
    return { orchestrator };
  }

  it('gives a room turn the reading tools, and nothing else', async () => {
    const call = vi.fn(async () => ({ text: '1200x800', isError: false, truncated: false }));
    craftAccess.current = {
      apps: [
        {
          id: 'photocraft',
          name: 'PhotoCraft',
          // Already narrowed by `craftReadOnlyAccess`: a room cannot approve a write.
          allowedTools: 'read-only',
          tools: [{ name: 'doc_inspect', annotations: { readOnlyHint: true } }],
        },
      ],
      call,
    };
    vi.mocked(runAgentToolChat).mockResolvedValue('read the document');

    const final = await roomWithTools().orchestrator.run();

    expect(runAgentToolChat).toHaveBeenCalled();
    const options = vi.mocked(runAgentToolChat).mock.calls.at(-1)?.[0];
    // What the loop was handed is already read-only — and the call function is the accessor's own.
    expect(options?.craftApps?.[0]).toMatchObject({ id: 'photocraft', allowedTools: 'read-only' });
    expect(options?.craftCall).toBe(call);
    expect(final.at(-1)?.content).toBe('read the document');
    craftAccess.current = undefined;
  });

  it('leaves the tool loop alone when there is no Craft access and no skills', async () => {
    craftAccess.current = undefined;

    await roomWithTools().orchestrator.run();

    expect(runAgentToolChat).not.toHaveBeenCalled();
  });
});
