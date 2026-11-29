import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleChatMessage } from './chatHandler.js';
import { loadEnabledAgentSkills, loadEnabledAgentWorkflows, runAgentToolChat } from '../agentChatTools.js';

const mocks = vi.hoisted(() => ({
  /** Agents the mocked store holds; empty means the message has no agent behind it. */
  agents: [] as Array<Record<string, unknown>>,
  start: vi.fn(() => ({ run: { id: 'run-1' }, signal: new AbortController().signal })),
  finish: vi.fn(),
  progress: vi.fn(),
}));

vi.mock('../agentChatTools.js', () => ({
  loadEnabledAgentSkills: vi.fn(() => []),
  loadEnabledAgentWorkflows: vi.fn(() => []),
  runAgentToolChat: vi.fn(),
}));

const craftMock = vi.hoisted(() => ({
  agentApps: vi.fn(() => [] as Array<Record<string, unknown>>),
  access: vi.fn(),
}));

vi.mock('../services/craft/index.js', () => ({
  craftRegistry: {
    agentApps: craftMock.agentApps,
    callTool: vi.fn(),
    available: () => false,
  },
  craftAccessForAgent: craftMock.access,
}));

vi.mock('../db/index.js', () => ({
  dbOperations: {
    getCollection: vi.fn((name: string) => (name === 'agents' ? mocks.agents : [])),
    addToCollection: vi.fn(),
    updateInCollection: vi.fn(),
  },
}));

// The handler records one usage row per request; the database is not this test's subject.
vi.mock('../services/usage/usageRecorder.js', () => ({ recordUsage: vi.fn() }));

// Nor are the run rows themselves — `agentRunRecorder.test.ts` owns those rules.
// What is tested here is *when* the handler opens and closes one.
vi.mock('../services/agents/agentRunRecorder.js', () => ({
  startAgentRun: mocks.start,
  finishAgentRun: mocks.finish,
  updateAgentRunProgress: mocks.progress,
}));

const mockedRunAgentToolChat = vi.mocked(runAgentToolChat);

function makeWs() {
  const sends: Array<Record<string, unknown>> = [];
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  const ws = {
    send: (raw: string) => sends.push(JSON.parse(raw) as Record<string, unknown>),
    on: (event: string, listener: (data: unknown) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    off: (event: string, listener: (data: unknown) => void) => {
      listeners.get(event)?.delete(listener);
    },
  };
  return {
    ws: ws as never,
    sends,
    /** Deliver a frame the way a real socket would. */
    emit: (event: string, data: unknown) => {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(data);
    },
  };
}

function makeAdapter() {
  return {
    isConnected: () => true,
    chat: vi.fn(async (_modelId: string, _messages: unknown, _params: unknown, onToken: (token: string) => void) => {
      onToken('Hel');
      onToken('lo');
      return 'Hello';
    }),
  };
}

const basePayload = {
  modelId: 'gemma3',
  messages: [{ role: 'user' as const, content: 'hi' }],
  requestId: 'req-1',
};

beforeEach(async () => {
  mocks.agents = [];
  mocks.start.mockClear();
  mocks.finish.mockClear();
  mocks.progress.mockClear();
  mockedRunAgentToolChat.mockClear();
  craftMock.agentApps.mockReturnValue([]);
  craftMock.access.mockResolvedValue({ ready: [], unavailable: [] });
  vi.mocked(loadEnabledAgentSkills).mockReturnValue([]);
  vi.mocked(loadEnabledAgentWorkflows).mockReturnValue([]);
  // Restore the agents-aware default: a test that overrode `getCollection` would
  // otherwise leak its implementation into every test after it.
  const { dbOperations } = await import('../db/index.js');
  vi.mocked(dbOperations.getCollection).mockImplementation((name: string) => (name === 'agents' ? mocks.agents : []));
});

describe('handleChatMessage (plain chat path)', () => {
  it('prepends the system prompt and streams tokens + complete tagged with requestId', async () => {
    const { ws, sends } = makeWs();
    const adapter = makeAdapter();

    await handleChatMessage(ws, { ...basePayload, systemPrompt: 'You are a pirate.' }, adapter as never, 3001);

    // The model sees the system message first.
    const [, msgs] = adapter.chat.mock.calls[0];
    expect(msgs).toEqual([
      expect.objectContaining({ role: 'system', content: 'You are a pirate.' }),
      expect.objectContaining({ role: 'user', content: 'hi' }),
    ]);

    expect(sends).toEqual([
      { type: 'token', requestId: 'req-1', token: 'Hel' },
      { type: 'token', requestId: 'req-1', token: 'lo' },
      { type: 'complete', requestId: 'req-1', content: 'Hello' },
    ]);
  });

  it('sends the messages verbatim when there is no system prompt', async () => {
    const { ws, sends } = makeWs();
    const adapter = makeAdapter();

    await handleChatMessage(ws, basePayload, adapter as never, 3001);

    const [, msgs] = adapter.chat.mock.calls[0];
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ role: 'user', content: 'hi' });
    expect(sends.some((s) => s.type === 'complete')).toBe(true);
  });

  it('reports a typed error with the requestId when the adapter throws', async () => {
    const { ws, sends } = makeWs();
    const adapter = makeAdapter();
    adapter.chat.mockRejectedValueOnce(new Error('adapter exploded'));

    await handleChatMessage(ws, basePayload, adapter as never, 3001);

    expect(sends).toEqual([{ type: 'error', requestId: 'req-1', error: 'adapter exploded' }]);
  });
});

describe('handleChatMessage (tool-capable agents)', () => {
  it('runs the agent tool chat and completes with its result', async () => {
    const { ws, sends } = makeWs();
    const adapter = makeAdapter();
    const ollama = { isConnected: () => true };
    const { dbOperations } = await import('../db/index.js');
    vi.mocked(dbOperations.getCollection).mockReturnValue([
      { id: 'agent-1', name: 'A', capabilities: { skillRead: true } },
    ]);
    mockedRunAgentToolChat.mockResolvedValue('tool result');

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, adapter as never, 3001, ollama as never);

    expect(mockedRunAgentToolChat).toHaveBeenCalledTimes(1);
    expect(sends).toContainEqual({ type: 'complete', requestId: 'req-1', content: 'tool result' });
    expect(adapter.chat).not.toHaveBeenCalled();
  });

  it('tells the model when attached images cannot be seen by the runtime', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();

    await handleChatMessage(
      ws,
      { ...basePayload, images: [{ name: 'cat.png', dataUrl: 'data:image/png;base64,AA' }] },
      adapter as never,
      3001,
    );

    const [, msgs] = adapter.chat.mock.calls[0] as [string, Array<{ role: string; content: string }>];
    expect(msgs[0]?.content).toContain('cannot see images');
  });

  it('adds the choices instruction only when the client opts in', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();

    await handleChatMessage(ws, { ...basePayload, allowChoices: true }, adapter as never, 3001);

    const [, msgs] = adapter.chat.mock.calls[0] as [string, Array<{ role: string; content: string }>];
    expect(msgs[0]?.content).toContain('```choices');
  });

  it("names the agent's skills, workflows and permissions in the system message", async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    mocks.agents = [
      { id: 'agent-1', name: 'Scout', role: 'researcher', capabilities: { skillRead: true, projectRead: true } },
    ];
    vi.mocked(loadEnabledAgentSkills).mockReturnValue([
      { id: 's1', name: 'Reddit top posts', description: 'Fetches the top posts of a subreddit', enabled: true },
    ] as never);
    vi.mocked(loadEnabledAgentWorkflows).mockReturnValue([
      { id: 'w1', name: 'Daily Shorts Pipeline', description: 'Builds the daily shorts' },
    ] as never);
    const ollama = { isConnected: () => true };

    await handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1', systemPrompt: 'Be brief.' },
      adapter as never,
      3001,
      ollama as never,
    );

    expect(mockedRunAgentToolChat).toHaveBeenCalledTimes(1);
    const options = mockedRunAgentToolChat.mock.calls[0]?.[0];
    const system = options?.baseMessages?.[0]?.content as string;
    expect(system).toContain('You are Scout (researcher)');
    expect(system).toContain('Reddit top posts — Fetches the top posts of a subreddit');
    expect(system).toContain('Daily Shorts Pipeline — Builds the daily shorts');
    expect(system).toContain('Studio permissions: read skills, read project nodes.');
  });

  it("overrides the request's context length with the agent's own", async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    mocks.agents = [
      {
        id: 'agent-1',
        name: 'Scout',
        role: 'researcher',
        capabilities: { skillRead: true, projectRead: true },
        contextLength: 32768,
      },
    ];
    vi.mocked(loadEnabledAgentSkills).mockReturnValue([
      { id: 's1', name: 'Reddit top posts', description: 'Fetches the top posts of a subreddit', enabled: true },
    ] as never);
    const ollama = { isConnected: () => true };

    await handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1', systemPrompt: 'Be brief.', params: { contextLength: 8192 } },
      adapter as never,
      3001,
      ollama as never,
    );

    const options = mockedRunAgentToolChat.mock.calls[0]?.[0];
    expect(options?.params).toMatchObject({ contextLength: 32768 });
  });

  it('clamps long capability descriptions so the system message stays lean', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    mocks.agents = [
      { id: 'agent-1', name: 'Scout', role: 'researcher', capabilities: { skillRead: true, projectRead: true } },
    ];
    vi.mocked(loadEnabledAgentSkills).mockReturnValue([
      { id: 's1', name: 'Essay', description: 'word '.repeat(2_000), enabled: true },
    ] as never);
    const ollama = { isConnected: () => true };

    await handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1', systemPrompt: 'Be brief.' },
      adapter as never,
      3001,
      ollama as never,
    );

    const options = mockedRunAgentToolChat.mock.calls[0]?.[0];
    const system = options?.baseMessages?.[0]?.content as string;
    expect(system).toContain('…');
    expect(system.length).toBeLessThan(2_600);
  });

  it('skips the tool loop in plan mode and asks the model for a plan', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    const ollama = { isConnected: () => true };
    const { dbOperations } = await import('../db/index.js');
    vi.mocked(dbOperations.getCollection).mockReturnValue([
      { id: 'agent-1', name: 'A', capabilities: { skillRead: true } },
    ]);
    mockedRunAgentToolChat.mockClear();

    await handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1', planMode: true },
      adapter as never,
      3001,
      ollama as never,
    );

    expect(mockedRunAgentToolChat).not.toHaveBeenCalled();
    expect(adapter.chat).toHaveBeenCalledTimes(1);
    const [, msgs] = adapter.chat.mock.calls[0] as [string, Array<{ role: string; content: string }>];
    expect(msgs[0]).toMatchObject({ role: 'system' });
    expect(msgs[0]?.content).toContain('You are in plan mode');
  });

  it('forwards each tool call as a frame, which is what the transcript records', async () => {
    const { ws, sends } = makeWs();
    const { dbOperations } = await import('../db/index.js');
    vi.mocked(dbOperations.getCollection).mockReturnValue([
      { id: 'agent-1', name: 'A', capabilities: { skillRead: true } },
    ]);
    mockedRunAgentToolChat.mockImplementation(async (options) => {
      options.onTool?.({ callId: 'call-1', name: 's_text_summarise', status: 'started' });
      options.onTool?.({
        callId: 'call-1',
        name: 's_text_summarise',
        status: 'completed',
        durationMs: 42,
      });
      return 'summarised';
    });

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, makeAdapter() as never, 3001, {
      isConnected: () => true,
    } as never);

    expect(sends).toContainEqual({
      type: 'tool_call',
      requestId: 'req-1',
      callId: 'call-1',
      name: 's_text_summarise',
    });
    expect(sends).toContainEqual({
      type: 'tool_result',
      requestId: 'req-1',
      callId: 'call-1',
      name: 's_text_summarise',
      status: 'completed',
      durationMs: 42,
    });
    // The reply still completes, and the frames never carry arguments.
    expect(sends).toContainEqual({ type: 'complete', requestId: 'req-1', content: 'summarised' });
    for (const frame of sends) {
      expect(frame).not.toHaveProperty('arguments');
    }
  });

  it('falls back to plain chat when the tool path throws', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    const { dbOperations } = await import('../db/index.js');
    vi.mocked(dbOperations.getCollection).mockReturnValue([
      { id: 'agent-1', name: 'A', capabilities: { skillCreate: true } },
    ]);
    mockedRunAgentToolChat.mockRejectedValue(new Error('tool loop'));

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, adapter as never, 3001, {
      isConnected: () => true,
    } as never);

    expect(adapter.chat).toHaveBeenCalledTimes(1);
  });
});

describe('handleChatMessage (integration availability)', () => {
  it('names an unavailable Craft grant and its reason instead of omitting it', async () => {
    const { ws } = makeWs();
    mocks.agents = [
      {
        id: 'agent-1',
        name: 'Scout',
        role: 'Researcher',
        capabilities: { skillRead: true },
        craftAppIds: ['wordcraft'],
      },
    ];
    craftMock.access.mockResolvedValue({
      ready: [],
      unavailable: [
        {
          id: 'wordcraft',
          name: 'WordCraft',
          reason: 'enabled but not connected. Press Connect in Integrations → Craft Suite.',
        },
      ],
    });
    mockedRunAgentToolChat.mockResolvedValue('I cannot reach WordCraft yet.');

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, makeAdapter() as never, 3001, {
      isConnected: () => true,
    } as never);

    expect(craftMock.access).toHaveBeenCalledWith(['wordcraft'], { ensure: true });
    const options = mockedRunAgentToolChat.mock.calls[0]?.[0];
    const system = options?.baseMessages?.[0]?.content as string;
    expect(system).toContain('WordCraft — enabled but not connected');
    expect(system).toContain('rather than saying you have no such tool');
    expect(options?.craftApps).toBeUndefined();
  });

  it('gives a ready Craft grant to the tool loop and names its tools in the prompt', async () => {
    const { ws } = makeWs();
    mocks.agents = [
      {
        id: 'agent-1',
        name: 'Scout',
        role: 'Researcher',
        capabilities: { skillRead: true },
        craftAppIds: ['wordcraft'],
      },
    ];
    craftMock.access.mockResolvedValue({
      ready: [
        {
          id: 'wordcraft',
          name: 'WordCraft',
          allowedTools: 'all',
          tools: [{ name: 'doc_new', title: 'New document', annotations: { readOnlyHint: false } }],
        },
      ],
      unavailable: [],
    });
    mockedRunAgentToolChat.mockResolvedValue('Created it.');

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, makeAdapter() as never, 3001, {
      isConnected: () => true,
    } as never);

    const options = mockedRunAgentToolChat.mock.calls[0]?.[0];
    const system = options?.baseMessages?.[0]?.content as string;
    expect(system).toContain('WordCraft — available (1 tools)');
    expect(system).toContain('ArtCraft apps available now:');
    expect(system).toContain('WordCraft: New document');
    expect(options?.craftApps).toEqual([
      expect.objectContaining({ id: 'wordcraft', name: 'WordCraft', allowedTools: 'all' }),
    ]);
    expect(typeof options?.craftCall).toBe('function');
  });
});

describe('handleChatMessage (approvals)', () => {
  it('holds a write, asks over the socket, and runs it only on a yes', async () => {
    const { ws, sends, emit } = makeWs();
    mocks.agents = [{ id: 'agent-1', name: 'Scout', capabilities: { skillRead: true } }];
    mockedRunAgentToolChat.mockImplementation(async (options) => {
      const approved = await options.approve?.({
        callId: 'call-1',
        name: 's_board',
        kind: 'studio',
        reason: '“Board task” — Add a card to the task board.',
      });
      return approved ? 'Card added.' : 'Nothing added.';
    });

    const done = handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, makeAdapter() as never, 3001, {
      isConnected: () => true,
    } as never);

    // The request goes out before anything can be decided.
    expect(sends).toContainEqual({
      type: 'approval_request',
      requestId: 'req-1',
      callId: 'call-1',
      name: 's_board',
      kind: 'studio',
      reason: '“Board task” — Add a card to the task board.',
    });

    emit(
      'message',
      Buffer.from(JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'call-1', approved: true })),
    );
    await done;

    expect(sends).toContainEqual({ type: 'complete', requestId: 'req-1', content: 'Card added.' });
  });

  it('logs the request and the decision, and never the arguments', async () => {
    const { ws, emit } = makeWs();
    mocks.agents = [{ id: 'agent-1', name: 'Scout', capabilities: { skillRead: true } }];
    const { dbOperations } = await import('../db/index.js');
    vi.mocked(dbOperations.addToCollection).mockClear();
    mockedRunAgentToolChat.mockImplementation(async (options) => {
      await options.approve?.({ callId: 'call-1', name: 's_board', kind: 'studio', reason: 'Adds a card.' });
      return 'Nothing added.';
    });

    const done = handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, makeAdapter() as never, 3001, {
      isConnected: () => true,
    } as never);
    emit('message', JSON.stringify({ type: 'tool_approval', requestId: 'req-1', callId: 'call-1', approved: false }));
    await done;

    const rows = vi
      .mocked(dbOperations.addToCollection)
      .mock.calls.filter(([collection]) => collection === 'activity')
      .map(([, row]) => row as Record<string, unknown>);

    expect(rows.map((row) => row.type)).toEqual(['agent.approval.requested', 'agent.approval.skipped']);
    expect(rows[1]?.message).toContain('Skipped by the user');
    for (const row of rows) {
      expect(row).not.toHaveProperty('arguments');
      expect(JSON.stringify(row)).not.toContain('callId');
    }
  });

  it('answers a held call with a no when the run is stopped', async () => {
    const { ws, sends } = makeWs();
    mocks.agents = [{ id: 'agent-1', name: 'Scout', capabilities: { skillRead: true } }];
    let sawAnswer: boolean | undefined;
    mockedRunAgentToolChat.mockImplementation(async (options) => {
      sawAnswer = await options.approve?.({
        callId: 'call-1',
        name: 's_board',
        kind: 'studio',
        reason: 'Adds a card.',
      });
      return 'Nothing added.';
    });

    const controller = new AbortController();
    const done = handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1' },
      makeAdapter() as never,
      3001,
      { isConnected: () => true } as never,
      { signal: controller.signal },
    );
    controller.abort();
    await done;

    // Nothing was clicked, and the run still finished: a held call cannot strand the loop.
    expect(sawAnswer).toBe(false);
    expect(sends.some((frame) => frame.type === 'complete')).toBe(true);
  });

  it('times a held call out into a no', async () => {
    const { ws } = makeWs();
    mocks.agents = [{ id: 'agent-1', name: 'Scout', capabilities: { skillRead: true } }];
    let sawAnswer: boolean | undefined;
    mockedRunAgentToolChat.mockImplementation(async (options) => {
      sawAnswer = await options.approve?.({
        callId: 'call-1',
        name: 's_board',
        kind: 'studio',
        reason: 'Adds a card.',
      });
      return 'Nothing added.';
    });

    await handleChatMessage(
      ws,
      { ...basePayload, agentId: 'agent-1' },
      makeAdapter() as never,
      3001,
      { isConnected: () => true } as never,
      { approvalTimeoutMs: 5 },
    );

    expect(sawAnswer).toBe(false);
  });
});

describe('handleChatMessage (agent runs)', () => {
  it('opens one run for an agent message and closes it as completed', async () => {
    const { ws } = makeWs();
    const adapter = makeAdapter();
    mocks.agents = [{ id: 'agent-1', name: 'A', capabilities: {} }];

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1', sessionId: 's1' }, adapter as never, 3001);

    expect(mocks.start).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        label: 'hi',
        trigger: 'chat',
        sessionId: 's1',
        modelId: 'gemma3',
      }),
    );
    expect(mocks.finish).toHaveBeenCalledWith('run-1', expect.objectContaining({ status: 'completed' }));
  });

  it('records no run when the message names no agent', async () => {
    const { ws } = makeWs();

    await handleChatMessage(ws, basePayload, makeAdapter() as never, 3001);

    // A plain model chat is a usage row, not agent work.
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.finish).not.toHaveBeenCalled();
  });

  it('records a run the client stopped as cancelled, not failed', async () => {
    const { ws } = makeWs();
    const controller = new AbortController();
    mocks.agents = [{ id: 'agent-1', name: 'A', capabilities: {} }];
    // The socket-close abort reaches the adapter, which rejects.
    mocks.start.mockImplementationOnce(() => {
      controller.abort();
      return { run: { id: 'run-1' }, signal: controller.signal };
    });
    const adapter = makeAdapter();
    adapter.chat.mockRejectedValueOnce(new Error('The operation was aborted'));

    await handleChatMessage(ws, { ...basePayload, agentId: 'agent-1' }, adapter as never, 3001);

    expect(mocks.finish).toHaveBeenCalledWith('run-1', expect.objectContaining({ status: 'cancelled' }));
  });
});
