import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@lofiaistudio/shared';
import { DISCORD_INTENTS, DiscordRelay, toInbound } from './discordRelay.js';
import { DiscordApiError, type DiscordApi, type DiscordSocket } from './discordClient.js';
import type { ChannelRelayHost } from './relay.js';

/**
 * Discord's relay, driven through a fake Gateway socket.
 *
 * The handshake is what these tests are about: `HELLO` must start a heartbeat and send `IDENTIFY`
 * with the intents, `READY` is the healthy pass, and `INVALID_SESSION` must stop rather than retry.
 */
function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'dc-1',
    platform: 'discord',
    name: 'Guild',
    workspace: '@lofi',
    agentIds: ['a1'],
    behavior: 'respond',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Channel;
}

function makeHost(initial: Channel = channel()) {
  const state = { channel: { ...initial } as Channel | null };
  const handled: Array<{ messageId: string; chatId: string; text: string }> = [];
  const errors: Array<string | null> = [];
  const host: ChannelRelayHost = {
    getChannel: () => state.channel,
    saveChannel: (_id, patch) => {
      state.channel = { ...(state.channel as Channel), ...patch };
    },
    setChannelError: (_id, message) => void errors.push(message),
    resolveToken: () => 'bot-token',
    handleInbound: async (_channel, message) => void handled.push(message),
  };
  return { host, state, handled, errors };
}

function fakeSocket() {
  const messages: Array<(frame: unknown) => void> = [];
  const closes: Array<(error?: Error) => void> = [];
  const sent: Array<Record<string, unknown>> = [];
  const socket: DiscordSocket = {
    onMessage: (handler) => {
      messages.push(handler);
      return () => messages.splice(messages.indexOf(handler), 1);
    },
    onClose: (handler) => {
      closes.push(handler);
      return () => closes.splice(closes.indexOf(handler), 1);
    },
    send: async (payload) => void sent.push(payload),
    close: () => void closes.forEach((handler) => handler()),
  };
  return {
    socket,
    sent,
    push: (frame: unknown) => messages.forEach((handler) => handler(frame)),
    closeWith: (e?: Error) => closes.forEach((h) => h(e)),
  };
}

function fakeApi(socket: ReturnType<typeof fakeSocket>) {
  const api: DiscordApi = {
    whoAmI: vi.fn(async () => ({ id: 'B1', username: 'lofi' })),
    gatewayUrl: vi.fn(async () => 'wss://fake'),
    openSocket: vi.fn(async () => socket.socket),
    postMessage: vi.fn(async () => ({ messageId: 'm1' })),
    listTextChannels: vi.fn(async () => [{ id: 'C1', name: 'general' }]),
  };
  return api;
}

/** A `MESSAGE_CREATE` dispatch packet. */
function messageCreate(content = 'hello', bot = false) {
  return {
    op: 0,
    t: 'MESSAGE_CREATE',
    s: 2,
    d: { id: 'msg-1', channel_id: 'C1', content, author: { id: 'U1', bot } },
  };
}

describe('toInbound', () => {
  it('maps a message onto the envelope and ignores bots, blanks and non-DMs', () => {
    expect(toInbound(messageCreate().d)).toMatchObject({ messageId: 'msg-1', channelId: 'C1', text: 'hello' });
    // Our own posts and other bots would loop.
    expect(toInbound(messageCreate('hello', true).d)).toBeUndefined();
    // No text — which is what a missing Message Content intent looks like.
    expect(toInbound(messageCreate('   ').d)).toBeUndefined();
    expect(toInbound(undefined)).toBeUndefined();
    expect(toInbound({ id: 'x' })).toBeUndefined();
  });
});

describe('DiscordRelay', () => {
  it('sends IDENTIFY with the intents once HELLO arrives, then handles messages after READY', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, handled } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api, jitterRatio: 0 });

    relay.start('dc-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());

    socket.push({ op: 10, d: { heartbeat_interval: 45_000 } });
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    expect(socket.sent[0]).toMatchObject({
      op: 2,
      d: { token: 'bot-token', intents: DISCORD_INTENTS },
    });

    // A dispatch before READY is ignored: the protocol says the session is not live yet.
    socket.push(messageCreate());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handled).toEqual([]);

    socket.push({ op: 0, t: 'READY', s: 1, d: { session_id: 's1' } });
    socket.push(messageCreate());

    await vi.waitFor(() => expect(handled).toHaveLength(1));
    expect(handled[0]).toMatchObject({ messageId: 'msg-1', chatId: 'C1', text: 'hello' });
    expect(relay.status('dc-1')?.lastMessageAt).toBeTruthy();

    relay.stopAll();
  });

  it('stops on INVALID_SESSION instead of retrying a broken token', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('dc-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());
    socket.push({ op: 9, d: false });

    await vi.waitFor(() => expect(relay.status('dc-1')?.phase).toBe('stopped'));
    expect(relay.status('dc-1')?.lastError).toContain('Message Content intent');
  });

  it('closes on RECONNECT so the shared loop backs off', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('dc-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(1));
    socket.push({ op: 7 });

    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(2));
    relay.stopAll();
  });

  it('refuses to run without a bot token', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    host.resolveToken = () => '';
    const relay = new DiscordRelay(host, { createClient: () => api });

    relay.start('dc-1');
    await vi.waitFor(() => expect(relay.status('dc-1')?.phase).toBe('stopped'));
    expect(api.openSocket).not.toHaveBeenCalled();
  });
});

describe('DiscordRelay — test and discover', () => {
  it('verifies a token with /users/@me', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();

    expect(await new DiscordRelay(host, { createClient: () => api }).test('bot-token')).toEqual({
      success: true,
      identity: '@lofi',
    });
  });

  it('reports a refused token with its hint, and asks for one at all', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.whoAmI = vi.fn(async () => {
      throw new DiscordApiError('unauthorized', 'invalid-token');
    });
    const { host } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api });

    expect(await relay.test('bot-token')).toMatchObject({ success: false, code: 'invalid-token' });
    expect(await relay.test('  ')).toMatchObject({ success: false, error: 'Paste the bot token first.' });
  });

  it('adopts the first text channel, and says when there is none', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, state } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api });

    expect(await relay.discover(channel())).toMatchObject({ success: true, chatId: 'C1', chatTitle: 'general' });
    expect(state.channel?.workspace).toBe('@lofi');

    api.listTextChannels = vi.fn(async () => []);
    expect(await relay.discover(channel())).toMatchObject({ success: false, code: 'chat-not-found' });

    host.resolveToken = () => '';
    expect(await relay.discover(channel())).toMatchObject({ success: false, code: 'invalid-token' });
  });

  it('maps a non-Discord failure onto the generic code', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.whoAmI = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const { host } = makeHost();

    expect(await new DiscordRelay(host, { createClient: () => api }).test('bot-token')).toMatchObject({
      success: false,
      code: 'unknown',
      error: 'socket hang up',
    });
  });
});

describe('DiscordRelay — sending and teardown', () => {
  it('sends an approved reply through the REST API', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api });

    await relay.send(channel(), 'C1', 'hello');

    expect(api.postMessage).toHaveBeenCalledWith('C1', 'hello', undefined);
  });

  it('treats an aborted session as teardown, not as a failure to retry', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, errors } = makeHost();
    const relay = new DiscordRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('dc-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());

    // A socket that closes with an AbortError is what a deliberate stop looks like.
    socket.closeWith(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    relay.stop('dc-1');

    await vi.waitFor(() => expect(relay.status('dc-1')).toBeUndefined());
    // Nothing was recorded as an error for a stop someone asked for.
    expect(errors.every((entry) => entry === null)).toBe(true);
  });
});
