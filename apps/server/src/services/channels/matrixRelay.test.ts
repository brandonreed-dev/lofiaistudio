import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@lofiaistudio/shared';
import { MatrixRelay } from './matrixRelay.js';
import { MatrixApiError, type MatrixApi } from './matrixClient.js';
import type { ChannelRelayHost } from './relay.js';

/**
 * Matrix's relay: cursor handling, the long poll, and the two things it must never do — replay the
 * room's history on connect, or advance the cursor before a batch is handled.
 */
function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'mx-1',
    platform: 'matrix',
    name: 'Room',
    workspace: '@lofi:example.org',
    homeserverUrl: 'https://matrix.org',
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
  const saved: Array<Partial<Channel>> = [];
  const host: ChannelRelayHost = {
    getChannel: () => state.channel,
    saveChannel: (_id, patch) => {
      saved.push(patch);
      state.channel = { ...(state.channel as Channel), ...patch };
    },
    setChannelError: vi.fn(),
    resolveToken: () => 'access-token',
    handleInbound: async (_channel, message) => void handled.push(message),
  };
  return { host, state, handled, saved };
}

/** A client whose sync script is consumed one call at a time, then parks. */
function scriptedClient(
  batches: Array<{ nextBatch: string; messages: Array<{ messageId: string; roomId: string; text: string }> }>,
) {
  let index = 0;
  const sync = vi.fn(async (since: string | undefined, _timeout: number, signal?: AbortSignal) => {
    const batch = batches[index];
    index += 1;
    if (batch) return batch;
    // Park like a real long poll with nothing to report.
    return new Promise<never>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
  });
  const api: MatrixApi = {
    whoAmI: vi.fn(async () => ({ userId: '@lofi:example.org' })),
    sync,
    sendMessage: vi.fn(async () => ({ eventId: '$sent' })),
    joinedRooms: vi.fn(async () => [{ id: '!room:example.org', name: '!room:example.org' }]),
  };
  return { api, sync };
}

describe('MatrixRelay', () => {
  it('primes the cursor without replaying history, then handles the next batch', async () => {
    const { host, handled, saved } = makeHost();
    const { api, sync } = scriptedClient([
      // The priming call: a cursor, no messages.
      { nextBatch: 'b1', messages: [] },
      // The first real batch.
      { nextBatch: 'b2', messages: [{ messageId: '$e1', roomId: '!room:example.org', text: 'hello' }] },
    ]);
    const relay = new MatrixRelay(host, { createClient: () => api, jitterRatio: 0 });

    relay.start('mx-1');
    await vi.waitFor(() => expect(handled).toHaveLength(1));

    // The priming call sent no cursor and asked for no wait.
    expect(sync.mock.calls[0]?.[0]).toBeUndefined();
    expect(sync.mock.calls[0]?.[1]).toBe(0);
    // The second call resumed from it.
    expect(sync.mock.calls[1]?.[0]).toBe('b1');
    expect(handled[0]).toMatchObject({ messageId: '$e1', chatId: '!room:example.org', text: 'hello' });
    // The cursor was saved, so a restart resumes instead of replaying.
    expect(saved.some((patch) => patch.lastSyncToken === 'b2')).toBe(true);

    relay.stopAll();
  });

  it('resumes from a stored cursor without a priming call', async () => {
    const { host } = makeHost(channel({ lastSyncToken: 'stored' }));
    const { api, sync } = scriptedClient([{ nextBatch: 'b2', messages: [] }]);
    const relay = new MatrixRelay(host, { createClient: () => api, jitterRatio: 0 });

    relay.start('mx-1');
    await vi.waitFor(() => expect(sync).toHaveBeenCalled());

    expect(sync.mock.calls[0]?.[0]).toBe('stored');
    relay.stopAll();
  });

  it('refuses to run without a homeserver URL and stops rather than retrying', async () => {
    const { host } = makeHost(channel({ homeserverUrl: '' }));
    const createClient = vi.fn();
    const relay = new MatrixRelay(host, { createClient, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('mx-1');
    await vi.waitFor(() => expect(relay.status('mx-1')?.phase).toBe('stopped'));

    expect(relay.status('mx-1')?.lastError).toContain('No homeserver URL');
    expect(createClient).not.toHaveBeenCalled();
  });

  it('sends a reply with a transaction id', async () => {
    const { host } = makeHost();
    const { api } = scriptedClient([]);
    const relay = new MatrixRelay(host, { createClient: () => api });

    await relay.send(channel(), '!room:example.org', 'hello');

    expect(api.sendMessage).toHaveBeenCalledWith(
      '!room:example.org',
      'hello',
      expect.stringMatching(/^lofi-\d+-1$/),
      undefined,
    );
  });
});

describe('MatrixRelay — test and discover', () => {
  it('adopts the first joined room', async () => {
    const { host, state } = makeHost();
    const { api } = scriptedClient([]);

    const result = await new MatrixRelay(host, { createClient: () => api }).discover(channel());

    expect(result).toMatchObject({ success: true, chatId: '!room:example.org', identity: '@lofi:example.org' });
    expect(state.channel?.workspace).toBe('@lofi:example.org');
  });

  it('says when the account has joined nothing', async () => {
    const { host } = makeHost();
    const { api } = scriptedClient([]);
    api.joinedRooms = vi.fn(async () => []);

    expect(await new MatrixRelay(host, { createClient: () => api }).discover(channel())).toMatchObject({
      success: false,
      code: 'chat-not-found',
    });
  });

  it('reports a missing homeserver as the panel\u2019s result, not a throw', async () => {
    const { host } = makeHost(channel({ homeserverUrl: '' }));
    const { api } = scriptedClient([]);

    expect(
      await new MatrixRelay(host, { createClient: () => api }).discover(channel({ homeserverUrl: '' })),
    ).toMatchObject({ success: false, code: 'webhook-conflict' });
  });

  it('maps a refused token and a transport failure onto results', async () => {
    const { host } = makeHost();
    const { api } = scriptedClient([]);
    api.whoAmI = vi.fn(async () => {
      throw new MatrixApiError('bad token', 'invalid-token');
    });
    expect(await new MatrixRelay(host, { createClient: () => api }).discover(channel())).toMatchObject({
      success: false,
      code: 'invalid-token',
    });

    api.whoAmI = vi.fn(async () => {
      throw 'plain string';
    });
    expect(await new MatrixRelay(host, { createClient: () => api }).discover(channel())).toMatchObject({
      success: false,
      code: 'unknown',
    });
  });

  it('explains that Matrix needs both a token and a homeserver to test', async () => {
    const { host } = makeHost();
    const { api } = scriptedClient([]);
    const relay = new MatrixRelay(host, { createClient: () => api });

    expect(await relay.test('  ')).toMatchObject({ success: false, error: 'Paste the access token first.' });
    expect(await relay.test('tok')).toMatchObject({ success: false, code: 'webhook-conflict' });
  });
});

describe('MatrixRelay — teardown and fatal errors', () => {
  it('treats an aborted sync as teardown, not a failure', async () => {
    const { host } = makeHost();
    const { api, sync } = scriptedClient([{ nextBatch: 'b1', messages: [] }]);
    const relay = new MatrixRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('mx-1');
    await vi.waitFor(() => expect(sync.mock.calls.length).toBeGreaterThanOrEqual(2));

    // Stop while the long poll is parked: the abort must not be recorded as an error.
    relay.stop('mx-1');
    await vi.waitFor(() => expect(relay.status('mx-1')).toBeUndefined());
  });

  it('stops when the homeserver refuses the token, instead of retrying it', async () => {
    const { host } = makeHost();
    const { api } = scriptedClient([]);
    api.sync = vi.fn(async () => {
      throw new MatrixApiError('bad token', 'invalid-token');
    });
    const relay = new MatrixRelay(host, { createClient: () => api, baseBackoffMs: 1, jitterRatio: 0 });

    relay.start('mx-1');
    await vi.waitFor(() => expect(relay.status('mx-1')?.phase).toBe('stopped'));

    expect(relay.status('mx-1')?.lastError).toBe('bad token');
  });
});
