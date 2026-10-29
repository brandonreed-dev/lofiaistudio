import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@lofiaistudio/shared';
import { SlackRelay, toInbound, type SlackRelayHost } from './slackRelay.js';
import type { SlackApi, SlackSocket } from './slackClient.js';
import { SlackApiError } from './slackClient.js';

/**
 * Slack's relay, driven through a fake socket.
 *
 * The three behaviours that matter are all about ordering and filtering: the envelope is acked
 * **before** the agent runs, our own posts and edits never reach the agent, and a missing app-level
 * token is a named failure rather than an empty socket.
 */
function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'sl-1',
    platform: 'slack',
    name: 'Team',
    workspace: '@lofi on acme',
    agentIds: ['a1'],
    behavior: 'respond',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Channel;
}

function makeHost(initial: Channel = channel(), appToken = 'xapp-1') {
  const state = { channel: { ...initial } as Channel | null };
  const handled: Array<{ messageId: string; chatId: string; text: string }> = [];
  const errors: Array<string | null> = [];
  const host: SlackRelayHost = {
    getChannel: () => state.channel,
    saveChannel: (_id, patch) => {
      state.channel = { ...(state.channel as Channel), ...patch };
    },
    setChannelError: (_id, message) => void errors.push(message),
    resolveToken: () => 'xoxb-bot',
    resolveAppToken: () => appToken,
    handleInbound: async (_channel, message) => void handled.push(message),
  };
  return { host, state, handled, errors };
}

/** A socket a test can push frames into. */
function fakeSocket() {
  const messages: Array<(frame: unknown) => void> = [];
  const closes: Array<(error?: Error) => void> = [];
  const sent: Array<Record<string, unknown>> = [];
  const socket: SlackSocket = {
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
    closeWith: (error?: Error) => closes.forEach((handler) => handler(error)),
  };
}

function fakeApi(socket: ReturnType<typeof fakeSocket>) {
  const api: SlackApi = {
    authTest: vi.fn(async () => ({ botName: 'lofi', teamName: 'Acme', teamId: 'T1' })),
    openSocketUrl: vi.fn(async () => 'wss://fake'),
    openSocket: vi.fn(async () => socket.socket),
    postMessage: vi.fn(async () => ({ ts: '1700000000.000100' })),
    listConversations: vi.fn(async () => [{ id: 'C123', name: 'general' }]),
  };
  return api;
}

/** A message event, as Socket Mode wraps it. */
function envelope(overrides: Record<string, unknown> = {}) {
  return {
    type: 'events_api',
    envelope_id: 'env-1',
    payload: {
      event: { type: 'message', channel: 'C123', ts: '1700000000.000200', text: 'hello', user: 'U1', ...overrides },
    },
  };
}

describe('toInbound', () => {
  it('maps a message event onto the neutral envelope', () => {
    expect(toInbound(envelope().payload)).toEqual({
      messageId: '1700000000.000200',
      chatId: 'C123',
      chatTitle: 'C123',
      text: 'hello',
    });
  });

  it('ignores our own posts, edits, joins and empty text', () => {
    expect(toInbound(envelope({ bot_id: 'B1' }).payload)).toBeUndefined();
    expect(toInbound(envelope({ subtype: 'message_changed' }).payload)).toBeUndefined();
    expect(toInbound(envelope({ subtype: 'channel_join' }).payload)).toBeUndefined();
    expect(toInbound(envelope({ text: '   ' }).payload)).toBeUndefined();
    expect(toInbound(undefined)).toBeUndefined();
    // A non-message event (a reaction, say) is not a turn either.
    expect(toInbound({ event: { type: 'reaction_added', user: 'U1' } })).toBeUndefined();
  });
});

describe('SlackRelay', () => {
  it('acks the envelope before handling it, then records the message', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, handled } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api, jitterRatio: 0 });

    relay.start('sl-1');
    // Wait for the socket itself: the frame handlers are registered once it exists.
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());

    socket.push({ type: 'hello' });
    socket.push(envelope());

    await vi.waitFor(() => expect(handled).toHaveLength(1));
    expect(socket.sent).toEqual([{ envelope_id: 'env-1' }]);
    expect(handled[0]).toMatchObject({ messageId: '1700000000.000200', chatId: 'C123', text: 'hello' });
    expect(relay.status('sl-1')?.lastMessageAt).toBeTruthy();

    relay.stopAll();
  });

  it('opens the socket with the app-level token, not the bot token', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();

    new SlackRelay(host, { createClient: () => api }).start('sl-1');
    await vi.waitFor(() => expect(api.openSocketUrl).toHaveBeenCalled());

    expect(api.openSocketUrl).toHaveBeenCalledWith('xapp-1', expect.anything());
  });

  it('refuses to connect without an app-level token, and says which one is missing', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost(channel(), '');
    const relay = new SlackRelay(host, { createClient: () => api, jitterRatio: 0 });

    relay.start('sl-1');
    await vi.waitFor(() => expect(relay.status('sl-1')?.phase).toBe('stopped'));

    // A missing credential is not retryable: hammering will not conjure an `xapp-` token.
    expect(relay.status('sl-1')?.lastError).toMatch(/app-level token/i);
    expect(api.openSocketUrl).not.toHaveBeenCalled();
  });

  it('reconnects with backoff when the socket closes', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('sl-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(1));

    socket.closeWith(new Error('socket dropped'));

    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(2));
    expect(relay.status('sl-1')?.phase).toBe('polling');

    relay.stopAll();
  });

  it('closes the socket on stop, so teardown does not leak a connection', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api });

    relay.start('sl-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());
    relay.stop('sl-1');

    await vi.waitFor(() => expect(relay.status('sl-1')).toBeUndefined());
  });
});

describe('SlackRelay — test and discover', () => {
  it('verifies a token with auth.test and reports the workspace', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).test('xoxb-1');

    expect(result).toEqual({ success: true, identity: '@lofi on Acme' });
  });

  it('reports a refused token with its hint', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.authTest = vi.fn(async () => {
      throw new SlackApiError('nope', 'invalid-token');
    });
    const { host } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).test('xoxb-bad');

    expect(result).toMatchObject({ success: false, code: 'invalid-token' });
    expect(result.hint).toContain('xoxb-');
  });

  it('asks for a token at all before calling Slack', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).test('   ');

    expect(result).toMatchObject({ success: false, code: 'invalid-token', error: 'Paste the bot token first.' });
    expect(api.authTest).not.toHaveBeenCalled();
  });

  it('adopts the first conversation the app can see', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, state } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).discover(channel());

    expect(result).toMatchObject({ success: true, chatId: 'C123', chatTitle: 'general' });
    expect(state.channel?.chatId).toBe('C123');
    expect(state.channel?.workspace).toBe('@lofi on Acme');
  });

  it('tells the user to message the app when it is in no conversations', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.listConversations = vi.fn(async () => []);
    const { host } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).discover(channel());

    expect(result).toMatchObject({ success: false, code: 'chat-not-found' });
    expect(result.hint).toContain('direct message');
  });

  it('refuses to discover without a saved bot token', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    host.resolveToken = () => '';

    const result = await new SlackRelay(host, { createClient: () => api }).discover(channel());

    expect(result).toMatchObject({ success: false, code: 'invalid-token' });
  });

  it('maps a non-Slack failure onto the generic code', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.authTest = vi.fn(async () => {
      throw new Error('socket hang up');
    });
    const { host } = makeHost();

    const result = await new SlackRelay(host, { createClient: () => api }).discover(channel());

    expect(result).toMatchObject({ success: false, code: 'unknown', error: 'socket hang up' });
    expect(result.hint).toContain('unexpected error');
  });
});

describe('SlackRelay — frames', () => {
  it('closes the socket when Slack says disconnect, so the loop reconnects', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('sl-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(1));

    socket.push({ type: 'disconnect', reason: 'restart' });

    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalledTimes(2));
    relay.stopAll();
  });

  it('ignores an ack-less frame rather than crashing on it', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host, handled } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api });

    relay.start('sl-1');
    await vi.waitFor(() => expect(api.openSocket).toHaveBeenCalled());
    socket.push({ type: 'events_api' });

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(handled).toEqual([]);
    relay.stopAll();
  });
});

describe('SlackRelay — sending', () => {
  it('sends an approved draft with chat.postMessage', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    const { host } = makeHost();

    await new SlackRelay(host, { createClient: () => api }).send(channel(), 'C123', 'hello');

    expect(api.postMessage).toHaveBeenCalledWith('C123', 'hello', undefined);
  });
});

describe('SlackRelay — fatal errors', () => {
  it('stops when Slack refuses the app token, instead of retrying it', async () => {
    const socket = fakeSocket();
    const api = fakeApi(socket);
    api.openSocketUrl = vi.fn(async () => {
      throw new SlackApiError('bad app token', 'invalid-token');
    });
    const { host } = makeHost();
    const relay = new SlackRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('sl-1');
    await vi.waitFor(() => expect(relay.status('sl-1')?.phase).toBe('stopped'));

    expect(relay.status('sl-1')?.lastError).toBe('bad app token');
  });
});
