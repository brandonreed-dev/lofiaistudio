import { describe, expect, it, vi } from 'vitest';
import { handleChatMessage } from './chatHandler.js';
import { runAgentToolChat } from '../agentChatTools.js';

vi.mock('../agentChatTools.js', () => ({
  loadEnabledAgentSkills: vi.fn(() => []),
  loadEnabledAgentWorkflows: vi.fn(() => []),
  runAgentToolChat: vi.fn(),
}));

vi.mock('../db/index.js', () => ({
  dbOperations: { getCollection: vi.fn(() => []) },
}));

// The handler records one usage row per request; the database is not this test's subject.
vi.mock('../services/usage/usageRecorder.js', () => ({ recordUsage: vi.fn() }));

const mockedRunAgentToolChat = vi.mocked(runAgentToolChat);

function makeWs() {
  const sends: Array<{ type?: string; requestId?: string; error?: string; token?: string; content?: string }> = [];
  const ws = { send: (raw: string) => sends.push(JSON.parse(raw)) } as never;
  return { ws, sends };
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
