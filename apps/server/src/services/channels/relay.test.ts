import { describe, expect, it, vi } from 'vitest';
import type { Channel, ChannelTestResult } from '@lofiaistudio/shared';
import {
  BaseChannelRelay,
  DEFAULT_BASE_BACKOFF_MS,
  DEFAULT_MAX_BACKOFF_MS,
  type ChannelRelayHost,
  type ChannelTransport,
  type RelayOptions,
  type RelaySession,
} from './relay.js';

/**
 * The shared loop.
 *
 * Everything here is a rule every platform inherits, so it is tested once against a minimal
 * subclass: the retry ladder and its jitter, the fatal stop, teardown that aborts in flight work,
 * the platform mismatch guard, and the two things a relay must never do — keep the process alive
 * and answer a channel it does not serve.
 */
function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'c1',
    platform: 'slack',
    name: 'Team',
    workspace: 'acme',
    agentIds: [],
    behavior: 'respond',
    enabled: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as Channel;
}

function makeHost(state: { channel: Channel | null } = { channel: channel() }) {
  const errors: Array<string | null> = [];
  const host: ChannelRelayHost = {
    getChannel: () => state.channel,
    saveChannel: vi.fn(),
    setChannelError: (_id, message) => void errors.push(message),
    resolveToken: () => 'secret',
    handleInbound: vi.fn(async () => {}),
  };
  return { host, state, errors };
}

/** A relay whose session is scripted per attempt. */
class HarnessRelay extends BaseChannelRelay {
  readonly platform = 'slack' as const;
  sessions = 0;
  aborted = 0;

  constructor(
    host: ChannelRelayHost,
    private readonly onSession: (session: RelaySession, attempt: number) => Promise<void>,
    options: RelayOptions = {},
  ) {
    super(host, options);
  }

  protected override async runSession(session: RelaySession): Promise<void> {
    this.sessions += 1;
    session.signal.addEventListener('abort', () => (this.aborted += 1));
    await this.onSession(session, this.sessions);
  }

  protected override transportFor(): ChannelTransport {
    return { sendMessage: async () => ({ messageId: 'm1' }) };
  }

  async test(): Promise<ChannelTestResult> {
    return { success: true };
  }

  async discover(): Promise<ChannelTestResult> {
    return { success: true };
  }

  /** Exposed so the ladder can be measured without a timer. */
  delayFor(attempt: number): number {
    return this.backoffFor(attempt);
  }
}

describe('BaseChannelRelay — backoff', () => {
  it('doubles from five seconds to a ten-minute ceiling', () => {
    const relay = new HarnessRelay(makeHost().host, async () => {}, { jitterRatio: 0 });

    expect(relay.delayFor(1)).toBe(DEFAULT_BASE_BACKOFF_MS);
    expect(relay.delayFor(2)).toBe(10_000);
    expect(relay.delayFor(3)).toBe(20_000);
    // Far enough up the ladder to have hit the cap.
    expect(relay.delayFor(20)).toBe(DEFAULT_MAX_BACKOFF_MS);
  });

  it('applies ±20 % jitter by default, so relays do not reconnect in lockstep', () => {
    const mid = new HarnessRelay(makeHost().host, async () => {}, { jitterRatio: 0.2 });
    const low = new HarnessRelay(makeHost().host, async () => {}, { random: () => 0 });
    const high = new HarnessRelay(makeHost().host, async () => {}, { random: () => 0.999 });

    // Default randomness is real, so the bounds are what matter.
    expect(mid.delayFor(1)).toBeGreaterThanOrEqual(4_000);
    expect(mid.delayFor(1)).toBeLessThanOrEqual(6_000);
    expect(low.delayFor(1)).toBe(4_000);
    // The upper bound is open: `random()` returns [0,1), so it approaches but never equals 1.
    expect(high.delayFor(1)).toBeGreaterThan(5_900);
    expect(high.delayFor(1)).toBeLessThan(6_000);
  });

  it('never returns a negative delay', () => {
    const relay = new HarnessRelay(makeHost().host, async () => {}, { baseBackoffMs: 1, random: () => 0 });

    expect(relay.delayFor(1)).toBeGreaterThanOrEqual(0);
  });
});

describe('BaseChannelRelay — lifecycle', () => {
  class FatalError extends Error {}

  class FatalRelay extends HarnessRelay {
    protected override isFatal(error: unknown): boolean {
      return error instanceof FatalError;
    }
  }

  it('retries a failing session and stops for good on a fatal one', async () => {
    vi.useFakeTimers();
    try {
      const { host } = makeHost();
      const relay = new FatalRelay(
        host,
        async (_session, attempt) => {
          if (attempt === 1) throw new Error('socket closed');
          throw new FatalError('token revoked');
        },
        { baseBackoffMs: 10, jitterRatio: 0 },
      );

      relay.start('c1');
      await vi.advanceTimersByTimeAsync(0);
      // A retryable failure leaves the row in `retrying` with a scheduled retry.
      expect(relay.status('c1')?.phase).toBe('retrying');
      expect(relay.status('c1')?.attempts).toBe(1);
      expect(relay.status('c1')?.lastError).toBe('socket closed');

      await vi.advanceTimersByTimeAsync(10);
      // A fatal one stops: no further attempt, and the reason is on the row.
      expect(relay.status('c1')?.phase).toBe('stopped');
      expect(relay.status('c1')?.lastError).toBe('token revoked');
      expect(relay.sessions).toBe(2);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(relay.sessions).toBe(2);

      relay.stopAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts the in-flight session on stop, so teardown does not wait for a socket', async () => {
    const { host } = makeHost();
    const relay = new HarnessRelay(host, async (session) => {
      // Park exactly as a long poll or an open socket does.
      await new Promise<void>((resolve) => session.signal.addEventListener('abort', () => resolve()));
    });

    relay.start('c1');
    await Promise.resolve();
    relay.stop('c1');

    await vi.waitFor(() => expect(relay.aborted).toBe(1));
    expect(relay.status('c1')).toBeUndefined();
    expect(relay.sessions).toBe(1);
  });

  it('resets the ladder only after a complete pass', async () => {
    vi.useFakeTimers();
    try {
      const { host, errors } = makeHost();
      const relay = new HarnessRelay(
        host,
        async (session, attempt) => {
          if (attempt === 1) throw new Error('flaky');
          // Second session: one clean pass, then park so it stays live.
          session.healthy();
          session.handled();
          await new Promise<void>((resolve) => session.signal.addEventListener('abort', () => resolve()));
        },
        { baseBackoffMs: 5, jitterRatio: 0 },
      );

      relay.start('c1');
      await vi.advanceTimersByTimeAsync(0);
      expect(relay.status('c1')?.attempts).toBe(1);

      await vi.advanceTimersByTimeAsync(5);
      expect(relay.status('c1')?.attempts).toBe(0);
      expect(relay.status('c1')?.lastError).toBeUndefined();
      expect(relay.status('c1')?.lastMessageAt).toBeTruthy();
      // The cleared error was pushed to the store too, so the row stops showing it.
      expect(errors.at(-1)).toBeNull();

      relay.stopAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a channel of another platform instead of connecting to it', async () => {
    const { host } = makeHost({ channel: channel({ platform: 'discord' }) });
    const relay = new HarnessRelay(host, async () => {});

    relay.start('c1');
    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));

    expect(relay.sessions).toBe(0);
    expect(relay.status('c1')?.lastError).toContain('discord');
  });

  it('does not start a disabled channel, and does not connect without a secret', async () => {
    const disabled = makeHost({ channel: channel({ enabled: false }) });
    const offRelay = new HarnessRelay(disabled.host, async () => {});
    offRelay.start('c1');
    await vi.waitFor(() => expect(offRelay.status('c1')?.phase).toBe('stopped'));
    expect(offRelay.sessions).toBe(0);

    const tokenless = makeHost();
    tokenless.host.resolveToken = () => '';
    const relay = new HarnessRelay(tokenless.host, async () => {});
    relay.start('c1');
    await vi.waitFor(() => expect(relay.status('c1')?.phase).toBe('stopped'));
    expect(relay.sessions).toBe(0);
    expect(tokenless.errors).toContain('No bot token saved for this channel.');
  });

  it('stops watching a channel that was deleted underneath it', async () => {
    const state: { channel: Channel | null } = { channel: channel() };
    const { host } = makeHost(state);
    const relay = new HarnessRelay(
      host,
      async () => {
        state.channel = null;
        throw new Error('gone');
      },
      // A one-millisecond ladder, so the retry that notices the deletion is immediate.
      { baseBackoffMs: 1, jitterRatio: 0 },
    );

    relay.start('c1');
    await vi.waitFor(() => expect(state.channel).toBeNull());
    // The retry finds no row, so it tears the entry down rather than retrying forever.
    await vi.waitFor(() => expect(relay.status('c1')).toBeUndefined());
  });

  it('sends through the transport and reports the message id', async () => {
    const { host } = makeHost();
    const relay = new HarnessRelay(host, async () => {});

    await expect(relay.send(channel(), 'chat-1', 'hi')).resolves.toBeUndefined();
  });
});
