import { describe, expect, it, vi } from 'vitest';
import type { Channel, ChannelApproval, ChannelMessage } from '@lofiaistudio/shared';
import { handleInboundMessage, type ChannelInboundDeps } from './channelInbound';
import type { TelegramApi, TelegramInboundMessage } from './telegramClient';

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

function inbound(overrides: Partial<TelegramInboundMessage> = {}): TelegramInboundMessage {
  return {
    updateId: 5,
    messageId: 42,
    chatId: '12345',
    chatTitle: 'Brandon',
    chatType: 'private',
    fromName: 'Brandon',
    text: 'hello bot',
    date: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function setup(overrides: Partial<ChannelInboundDeps> = {}) {
  const messages: ChannelMessage[] = [];
  const approvals: ChannelApproval[] = [];
  const patches: Array<{ channelId: string; patch: Partial<Channel> }> = [];
  let seq = 0;

  const deps: ChannelInboundDeps = {
    listMessages: () => messages,
    addMessage: (entry) => void messages.push(entry),
    updateChannel: (channelId, patch) => void patches.push({ channelId, patch }),
    runAgent: async () => 'a reply',
    addApproval: (approval) => void approvals.push(approval),
    now: () => '2026-01-01T00:00:00.000Z',
    newId: () => `id-${++seq}`,
    ...overrides,
  };

  const sendMessage = vi.fn(async () => ({ messageId: 99 }));
  const api = { sendMessage } as unknown as TelegramApi;

  return { deps, messages, approvals, patches, api, sendMessage };
}

describe('handleInboundMessage', () => {
  it('records the inbound message, replies, and records the reply', async () => {
    const { deps, messages, api, sendMessage } = setup();

    await handleInboundMessage(deps, channel(), inbound(), api);

    expect(messages.map((m) => [m.direction, m.content])).toEqual([
      ['in', 'hello bot'],
      ['out', 'a reply'],
    ]);
    expect(messages[0]?.platformMessageId).toBe('42');
    expect(messages[1]?.platformMessageId).toBe('99');
    expect(sendMessage).toHaveBeenCalledWith('12345', 'a reply');
  });

  it('adopts the chat on first contact', async () => {
    const { deps, patches, api } = setup();

    await handleInboundMessage(deps, channel({ chatId: undefined, chatTitle: undefined }), inbound(), api);

    expect(patches).toContainEqual({
      channelId: 'c1',
      patch: { chatId: '12345', chatTitle: 'Brandon' },
    });
  });

  it('does not re-adopt a chat it already knows', async () => {
    const { deps, patches, api } = setup();

    await handleInboundMessage(deps, channel({ chatTitle: 'Brandon' }), inbound(), api);

    expect(patches.filter((entry) => 'chatId' in entry.patch)).toEqual([]);
  });

  it('records but never replies on a readonly channel', async () => {
    const { deps, messages, api, sendMessage } = setup();

    await handleInboundMessage(deps, channel({ behavior: 'readonly' }), inbound(), api);

    expect(messages.map((m) => m.direction)).toEqual(['in']);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('holds a drafted reply for approval instead of sending it', async () => {
    const { deps, messages, approvals, api, sendMessage } = setup();

    await handleInboundMessage(deps, channel({ behavior: 'approval' }), inbound(), api);

    expect(messages.map((m) => m.direction)).toEqual(['in']);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(approvals).toEqual([
      expect.objectContaining({
        channelId: 'c1',
        chatId: '12345',
        inboundText: 'hello bot',
        draftReply: 'a reply',
        status: 'pending',
      }),
    ]);
  });

  it('ignores a redelivered update', async () => {
    const { deps, messages, api, sendMessage } = setup();
    messages.push({
      id: 'old',
      channelId: 'c1',
      role: 'user',
      direction: 'in',
      content: 'hello bot',
      platformMessageId: '42',
      timestamp: '2026-01-01T00:00:00.000Z',
    });

    await handleInboundMessage(deps, channel(), inbound(), api);

    expect(messages).toHaveLength(1);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('writes an agent failure to the transcript instead of throwing', async () => {
    const { deps, messages, api, sendMessage } = setup({
      runAgent: async () => {
        throw new Error('no connected text model');
      },
    });

    await expect(handleInboundMessage(deps, channel(), inbound(), api)).resolves.toBeUndefined();

    expect(messages).toHaveLength(2);
    expect(messages[1]?.content).toContain('no connected text model');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('passes the inbound text to the agent', async () => {
    const runAgent = vi.fn(async () => 'ok');
    const { deps, api } = setup({ runAgent });

    await handleInboundMessage(deps, channel(), inbound({ text: 'what is local AI?' }), api);

    expect(runAgent).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), 'what is local AI?');
  });
});
