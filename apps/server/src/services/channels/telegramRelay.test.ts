import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@lofiaistudio/shared';
import { TelegramRelay, type RelayHost } from './telegramRelay';
import { TelegramAbortError, TelegramApiError, type TelegramApi, type TelegramInboundMessage } from './telegramClient';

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

function update(updateId: number, text: string): TelegramInboundMessage {
  return {
    updateId,
    messageId: updateId * 10,
    chatId: '12345',
    chatTitle: 'Brandon',
    chatType: 'private',
    fromName: 'Brandon',
    text,
    date: '2026-01-01T00:00:00.000Z',
  };
}

/** An in-memory host: the "database" the relay reads and writes. */
function makeHost(initial: Channel = channel()) {
  const state = { channel: { ...initial } };
  const handled: TelegramInboundMessage[] = [];
  const errors: Array<string | null> = [];
  const host: RelayHost = {
    getChannel: () => state.channel,
    saveChannel: (_channelId, patch) => {
      state.channel = { ...state.channel, ...patch };
    },
    setChannelError: (_channelId, message) => void errors.push(message),
    resolveToken: () => 'tok',
    handleInbound: async (_channel, message) => void handled.push(message),
  };
  return { host, state, handled, errors };
}

/**
 * A scripted `TelegramApi`. Batches are returned in order; once the script runs
 * out, `getUpdates` hangs until aborted — exactly like a real long poll with
 * nothing to report, so the loop parks instead of spinning.
 */
function scriptedApi(batches: TelegramInboundMessage[][], failures: Error[] = []) {
  const offsets: number[] = [];
  let call = 0;

  const getUpdates = vi.fn((offset: number, _timeout: number, signal?: AbortSignal) => {
    offsets.push(offset);
    const failure = failures[call];
    call += 1;
    if (failure) return Promise.reject(failure);
    const batch = batches.shift();
    if (batch) return Promise.resolve(batch);
    return new Promise<TelegramInboundMessage[]>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new TelegramAbortError()));
    });
  });

  const api = {
    getMe: vi.fn(async () => ({
      id: 1,
      username: 'my_bot',
      firstName: 'Bot',
      canJoinGroups: true,
      canReadAllGroupMessages: false,
    })),
    getUpdates,
    sendMessage: vi.fn(async () => ({ messageId: 5 })),
    deleteWebhook: vi.fn(async () => {}),
  } as unknown as TelegramApi;

  return { api, offsets, getUpdates };
}

/** A relay with an instant backoff, so retries do not slow the suite down. */
function makeRelay(host: RelayHost, api: TelegramApi) {
  return new TelegramRelay(host, {
    createClient: () => api,
    baseBackoffMs: 1,
    maxBackoffMs: 2,
    pollTimeoutSeconds: 30,
  });
}

describe('TelegramRelay', () => {
  it('polls, handles each update, and advances the watermark past it', async () => {
    const { host, state, handled } = makeHost();
    const { api, offsets } = scriptedApi([[update(7, 'one'), update(8, 'two')]]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(handled).toHaveLength(2));
    expect(handled.map((entry) => entry.text)).toEqual(['one', 'two']);
    expect(state.channel.lastUpdateId).toBe(8);
    // The first poll starts at 1, because nothing has been handled yet; the next
    // resumes above the highest handled update.
    expect(offsets[0]).toBe(1);
    await vi.waitFor(() => expect(offsets).toContain(9));

    relay.stopAll();
  });

  it('clears any webhook before polling, which would otherwise block getUpdates', async () => {
    const { host } = makeHost();
    const { api } = scriptedApi([]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(api.deleteWebhook).toHaveBeenCalled());
    relay.stopAll();
  });

  it('stops for an invalid token rather than hammering Telegram', async () => {
    const { host, errors } = makeHost();
    const { api } = scriptedApi([], [new TelegramApiError('Unauthorized', 'invalid-token')]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));
    expect(relay.status('c1')?.lastError).toBe('Unauthorized');
    expect(errors.at(-1)).toBe('Unauthorized');
    relay.stopAll();
  });

  it('stops when another process already owns the bot', async () => {
    const { host } = makeHost();
    const { api, getUpdates } = scriptedApi([], [new TelegramApiError('Conflict', 'already-polling')]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));
    // One attempt only: retrying a second consumer makes the conflict worse.
    expect(getUpdates).toHaveBeenCalledTimes(1);
    relay.stopAll();
  });

  it('backs off and retries a transient failure, then clears the error', async () => {
    const { host, handled, errors } = makeHost();
    const { api, getUpdates } = scriptedApi(
      [[update(3, 'recovered')]],
      [new TelegramApiError('Network', 'unreachable')],
    );
    const relay = makeRelay(host, api);

    relay.watch('c1');

    // The failure reaches the channel row (which is what the UI shows)...
    await vi.waitFor(() => expect(errors).toContain('Network'));
    // ...and the loop keeps going rather than giving up: the retry delivers.
    await vi.waitFor(() => expect(handled).toHaveLength(1));
    expect(getUpdates.mock.calls.length).toBeGreaterThanOrEqual(2);
    // A healthy window clears the error again.
    await vi.waitFor(() => expect(errors.at(-1)).toBeNull());
    expect(relay.status('c1')?.lastError).toBeUndefined();
    expect(relay.status('c1')?.attempts).toBe(0);

    relay.stopAll();
  });

  it('waits longer after each consecutive failure, up to the cap', async () => {
    vi.useFakeTimers();
    try {
      const { host } = makeHost();
      // Every attempt fails, so the relay walks the backoff ladder.
      const { api } = scriptedApi(
        [],
        [
          new TelegramApiError('down', 'unreachable'),
          new TelegramApiError('down', 'unreachable'),
          new TelegramApiError('down', 'unreachable'),
        ],
      );
      const relay = new TelegramRelay(host, {
        createClient: () => api,
        baseBackoffMs: 1000,
        maxBackoffMs: 4000,
        pollTimeoutSeconds: 30,
        // The ladder is pinned here; the ± jitter that spreads real relays out is pinned in
        // `relay.test.ts`, where it can be measured with injected randomness.
        jitterRatio: 0,
      });

      relay.watch('c1');
      await vi.advanceTimersByTimeAsync(0);
      expect(relay.status('c1')?.attempts).toBe(1);
      expect(relay.status('c1')?.phase).toBe('retrying');
      expect(relay.status('c1')?.nextRetryAt).toBeTruthy();

      // 1s → second failure; 2s → third. The ladder doubles each time.
      await vi.advanceTimersByTimeAsync(1000);
      expect(relay.status('c1')?.attempts).toBe(2);
      await vi.advanceTimersByTimeAsync(2000);
      expect(relay.status('c1')?.attempts).toBe(3);

      // The next attempt has no scripted failure, so it parks in a long poll.
      await vi.advanceTimersByTimeAsync(4000);
      expect(relay.status('c1')?.phase).toBe('polling');
      // Still elevated: only a delivered update resets the ladder.
      expect(relay.status('c1')?.attempts).toBe(3);

      relay.stopAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it('honours a rate-limit retry_after instead of its own backoff', async () => {
    vi.useFakeTimers();
    try {
      const { host } = makeHost();
      const { api } = scriptedApi([], [new TelegramApiError('slow down', 'rate-limited', 30)]);
      const relay = makeRelay(host, api);

      relay.watch('c1');
      await vi.advanceTimersByTimeAsync(0);

      expect(relay.status('c1')?.phase).toBe('retrying');
      expect(relay.status('c1')?.lastError).toBe('slow down');
      // 30 seconds, not the relay's own 1ms backoff.
      const wait = Date.parse(relay.status('c1')!.nextRetryAt!) - Date.now();
      expect(wait).toBeGreaterThan(29_000);

      relay.stopAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never starts for a disabled channel', async () => {
    const { host } = makeHost(channel({ enabled: false }));
    const { api, getUpdates } = scriptedApi([]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));
    expect(getUpdates).not.toHaveBeenCalled();
    relay.stopAll();
  });

  it('stops and says so when no token is saved', async () => {
    const { host, errors } = makeHost();
    const { api, getUpdates } = scriptedApi([]);
    const relay = makeRelay({ ...host, resolveToken: () => '' }, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));
    expect(relay.status('c1')?.lastError).toContain('No bot token');
    expect(errors.at(-1)).toContain('No bot token');
    expect(getUpdates).not.toHaveBeenCalled();
    relay.stopAll();
  });

  it('stops when the channel is deleted mid-flight', async () => {
    const { host } = makeHost();
    const { api } = scriptedApi([]);
    const relay = makeRelay({ ...host, getChannel: () => null }, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.status('c1')).toBeUndefined());
  });

  it('aborts the in-flight poll on stop and forgets the channel', async () => {
    const { host } = makeHost();
    const { api } = scriptedApi([]);
    const relay = makeRelay(host, api);

    relay.watch('c1');
    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('polling'));

    relay.stop('c1');

    expect(relay.status('c1')).toBeUndefined();
    expect(relay.statuses()).toEqual([]);
  });

  it('re-arms a stopped relay on restart', async () => {
    const { host, handled } = makeHost();
    const { api } = scriptedApi([[update(1, 'after restart')]]);
    const relay = makeRelay(host, api);

    relay.watch('c1');
    relay.stop('c1');
    relay.restart('c1');

    await vi.waitFor(() => expect(handled).toHaveLength(1));
    relay.stopAll();
  });

  it('is idempotent while a loop is live', async () => {
    const { host } = makeHost();
    const { api, getUpdates } = scriptedApi([]);
    const relay = makeRelay(host, api);

    relay.watch('c1');
    await vi.waitFor(() => expect(getUpdates).toHaveBeenCalledTimes(1));
    relay.watch('c1');

    expect(getUpdates).toHaveBeenCalledTimes(1);
    relay.stopAll();
  });

  it('reports the polling phase and when it started', async () => {
    const { host } = makeHost();
    const { api } = scriptedApi([]);
    const relay = makeRelay(host, api);

    relay.watch('c1');

    await vi.waitFor(() => expect(relay.statuses()).toHaveLength(1));
    const status = relay.statuses()[0]!;
    expect(status.channelId).toBe('c1');
    expect(status.phase).toBe('polling');
    expect(status.pollingSince).toBeTruthy();
    relay.stopAll();
  });
});

describe('TelegramRelay — test and discover', () => {
  it('delegates the token check to the service when one is wired', async () => {
    const { host } = makeHost();
    const testToken = vi.fn(async () => ({ success: true, identity: '@my_bot' }));
    const relay = new TelegramRelay(host, { createClient: () => scriptedApi([]).api, testToken });

    expect(await relay.test('123:abc')).toEqual({ success: true, identity: '@my_bot' });
    expect(testToken).toHaveBeenCalledWith('123:abc');
  });

  it('says so when no token check is configured, rather than pretending it passed', async () => {
    const { host } = makeHost();
    const relay = new TelegramRelay(host, { createClient: () => scriptedApi([]).api });

    expect(await relay.test('123:abc')).toMatchObject({ success: false, code: 'unknown' });
  });

  it('discovers the chat from the newest waiting update, and records who the bot is', async () => {
    const { host, state } = makeHost();
    const { api } = scriptedApi([[update(1, 'hello')]]);
    const relay = new TelegramRelay(host, { createClient: () => api, pollTimeoutSeconds: 0 });

    const result = await relay.discover(state.channel!);

    expect(result).toMatchObject({ success: true, identity: '@my_bot', chatId: '12345' });
    expect(state.channel?.chatId).toBe('12345');
    expect(state.channel?.workspace).toBe('@my_bot');
    // The watermark is untouched, so the relay still answers that first message.
    expect(state.channel?.lastUpdateId).toBeUndefined();
  });

  it('tells the user to message the bot when nothing is waiting', async () => {
    const { host, state } = makeHost();
    // `scriptedApi` parks when it runs out of batches; discover asks once and expects an answer.
    const api = { ...scriptedApi([]).api, getUpdates: vi.fn(async () => []) } as unknown as TelegramApi;
    const relay = new TelegramRelay(host, { createClient: () => api });

    const result = await relay.discover(state.channel!);

    expect(result).toMatchObject({ success: false, code: 'chat-not-found' });
    expect(result.hint).toContain('send your bot a message');
  });

  it('refuses to discover without a token, and reports a transport failure as a result', async () => {
    const { host, state } = makeHost();
    host.resolveToken = () => '';
    const tokenless = new TelegramRelay(host, { createClient: () => scriptedApi([]).api });
    expect(await tokenless.discover(state.channel!)).toMatchObject({ success: false, code: 'invalid-token' });

    const failing = makeHost();
    const { api } = scriptedApi([], []);
    api.getMe = vi.fn(async () => {
      throw new TelegramApiError('unauthorized', 'invalid-token');
    });
    const relay = new TelegramRelay(failing.host, { createClient: () => api });
    expect(await relay.discover(failing.state.channel!)).toMatchObject({ success: false, code: 'invalid-token' });

    // A non-Telegram throw is still a result, never an exception out of a route.
    api.getMe = vi.fn(async () => {
      throw 'plain string';
    });
    expect(await relay.discover(failing.state.channel!)).toMatchObject({ success: false, code: 'unknown' });
  });

  it('sends an approved reply through the bot API', async () => {
    const { host } = makeHost();
    const { api } = scriptedApi([]);
    const relay = new TelegramRelay(host, { createClient: () => api });

    await relay.send(channel(), '12345', 'hello from the panel');

    expect(api.sendMessage).toHaveBeenCalledWith('12345', 'hello from the panel');
  });
});
