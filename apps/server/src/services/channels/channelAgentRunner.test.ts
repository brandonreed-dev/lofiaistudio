import { describe, expect, it, vi } from 'vitest';
import type { Agent, Channel } from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../../adapters/index.js';
import { resolveChannelAgent, runChannelAgent, type ChannelTurn } from './channelAgentRunner';

// Usage recording is covered by the recorder's own tests; keep this suite off the store.
vi.mock('../usage/usageRecorder.js', () => ({
  measureUsage: async (_meta: unknown, fn: () => Promise<unknown>) => fn(),
  recordUsage: vi.fn(),
}));

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'c1',
    platform: 'telegram',
    name: 'Brandon DM',
    workspace: '@my_bot',
    agentIds: ['a1'],
    behavior: 'respond',
    enabled: true,
    chatId: '12345',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    id: 'a1',
    name: 'JAYNE',
    role: 'assistant',
    model: 'gemma3',
    systemPrompt: 'You are JAYNE.',
    status: 'idle',
    project: '',
    avatar: 'J',
    colorA: '#111',
    colorB: '#222',
    skillIds: [],
    workflowIds: [],
    runCount: 0,
    capabilities: {
      skillRead: true,
      skillCreate: false,
      skillUpdate: false,
      skillDelete: false,
      projectRead: true,
      projectWrite: false,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A registry whose single model is served by a recording chat adapter. */
function registryFor(reply = 'hello there') {
  const chat = vi.fn(async () => reply);
  const registry = {
    findModel: vi.fn(async () => ({ adapter: { chat }, model: { id: 'gemma3' } })),
  } as unknown as AdapterRegistry;
  return { registry, chat };
}

const CONVERSATION: ChannelTurn[] = [{ role: 'user', content: 'hello bot' }];

describe('resolveChannelAgent', () => {
  it('returns the first agent that still exists', () => {
    const agents = { a2: agent({ id: 'a2', name: 'Second' }) };

    expect(resolveChannelAgent(channel({ agentIds: ['gone', 'a2'] }), (id) => agents[id as 'a2'] ?? null)?.name).toBe(
      'Second',
    );
  });

  it('returns null when none of the channel agents exist', () => {
    expect(resolveChannelAgent(channel(), () => null)).toBeNull();
  });
});

describe('runChannelAgent', () => {
  it('sends the agent system prompt followed by the conversation', async () => {
    const { registry, chat } = registryFor();

    const reply = await runChannelAgent({ getAgent: () => agent(), registry }, channel(), CONVERSATION);

    expect(reply).toBe('hello there');
    const [modelId, messages] = chat.mock.calls[0]!;
    expect(modelId).toBe('gemma3');
    expect(messages.map((m: { role: string; content: string }) => [m.role, m.content])).toEqual([
      ['system', 'You are JAYNE.'],
      ['user', 'hello bot'],
    ]);
  });

  it('omits the system message when the agent has no prompt', async () => {
    const { registry, chat } = registryFor();

    await runChannelAgent({ getAgent: () => agent({ systemPrompt: '  ' }), registry }, channel(), CONVERSATION);

    expect(chat.mock.calls[0]![1].map((m: { role: string }) => m.role)).toEqual(['user']);
  });

  it('falls back to the default model when the agent names none', async () => {
    const { registry, chat } = registryFor();

    await runChannelAgent(
      { getAgent: () => agent({ model: '' }), registry, defaultModel: 'qwen3:4b' },
      channel(),
      CONVERSATION,
    );

    expect(chat).toHaveBeenCalledWith('gemma3', expect.anything(), expect.anything(), undefined, expect.any(Function));
    expect(registry.findModel).toHaveBeenCalledWith('qwen3:4b');
  });

  it('works with no agents at all, using the default model', async () => {
    const { registry, chat } = registryFor();

    await runChannelAgent({ getAgent: () => null, registry, defaultModel: 'qwen3:4b' }, channel(), CONVERSATION);

    expect(registry.findModel).toHaveBeenCalledWith('qwen3:4b');
    expect(chat.mock.calls[0]![1].map((m: { role: string }) => m.role)).toEqual(['user']);
  });

  it('explains itself when there is no model to answer with', async () => {
    const { registry } = registryFor();

    await expect(
      runChannelAgent({ getAgent: () => agent({ model: '' }), registry }, channel(), CONVERSATION),
    ).rejects.toThrow(/No model to answer with/);
  });

  it('explains itself when the model is not connected', async () => {
    const registry = { findModel: vi.fn(async () => undefined) } as unknown as AdapterRegistry;

    await expect(runChannelAgent({ getAgent: () => agent(), registry }, channel(), CONVERSATION)).rejects.toThrow(
      /No connected text model/,
    );
  });

  it('trims the reply', async () => {
    const { registry } = registryFor('  spaced  ');

    await expect(runChannelAgent({ getAgent: () => agent(), registry }, channel(), CONVERSATION)).resolves.toBe(
      'spaced',
    );
  });

  it('says something when the model returns nothing', async () => {
    const { registry } = registryFor('   ');

    await expect(runChannelAgent({ getAgent: () => agent(), registry }, channel(), CONVERSATION)).resolves.toContain(
      'empty reply',
    );
  });
});
