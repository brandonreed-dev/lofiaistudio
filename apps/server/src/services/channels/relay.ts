/**
 * relay.ts
 *
 * The channel-relay contract, and the loop every platform shares.
 *
 * A channel relay holds one long-lived connection per enabled channel. The transports differ
 * wildly — Telegram long-polls `getUpdates`, Slack opens a Socket Mode websocket, Matrix long-polls
 * `/sync` — but the *lifecycle* is identical on every one: start with a fresh connection and a
 * fresh credential, back off exponentially when the transport fails, stop for good on failures that
 * retrying cannot fix, and tear down without keeping the process alive.
 *
 * That lifecycle lives here once. A platform subclass supplies three things:
 *
 * - `runSession(session)` — one connection's whole life; return when it closes cleanly, throw when
 *   it failed. The base decides whether to retry, how long to wait, and what the row shows.
 * - `transportFor(channel)` — how to send a reply.
 * - `test` / `discover` — "which bot is this token?" and "which chat are we in?".
 *
 * The watermark is the platform's own resume marker (Telegram's `update_id`, Matrix's
 * `next_batch`). It is advanced **after** a message is handled, and the inbound handler
 * de-duplicates on the platform message id, so a crash between "replied" and "watermark saved"
 * cannot answer the same message twice.
 */

import type {
  Channel,
  ChannelPlatform,
  ChannelRelayPhase,
  ChannelRelayStatus,
  ChannelTestResult,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';

/** One inbound message, flattened to what the app needs. The raw payload is never stored. */
export interface InboundMessage {
  /** Platform message id — what de-duplication keys on. */
  messageId: string;
  chatId: string;
  chatTitle: string;
  text: string;
  /**
   * The platform's resume marker for this message, when there is one.
   *
   * Telegram numbers every update, so the relay persists `update_id`. Matrix resumes per *batch*
   * (`next_batch`), so it has none and the relay saves its cursor once per batch instead.
   */
  cursor?: number;
}

/** What a relay needs in order to send a reply back. */
export interface ChannelTransport {
  sendMessage(chatId: string, text: string, signal?: AbortSignal): Promise<{ messageId?: string | number }>;
}

/** Everything a relay needs from the rest of the app — storage and the agent, nothing else. */
export interface ChannelRelayHost {
  getChannel(channelId: string): Channel | null;
  /** Persist a patch (chat id, watermark, timestamps). */
  saveChannel(channelId: string, patch: Partial<Channel>): void;
  /** Record or clear the transport error the channel row shows (`null` clears). */
  setChannelError(channelId: string, message: string | null): void;
  /** The platform's primary secret (bot token / access token), or `''` when none is saved. */
  resolveToken(channel: Channel): string;
  /** Record the inbound message and reply (or hold a draft) per the channel's behaviour. */
  handleInbound(channel: Channel, message: InboundMessage, transport: ChannelTransport): Promise<void>;
}

/** What a platform subclass gets for one connection attempt. */
export interface RelaySession {
  channel: Channel;
  /** The primary secret, already resolved and decrypted. */
  secret: string;
  signal: AbortSignal;
  /** One complete, error-free pass: clear the recorded error and reset the attempt count. */
  healthy(): void;
  /** A message was handled; stamps `lastMessageAt` on the row. */
  handled(): void;
}

/** The contract. One instance per platform, wired in `services/channels/index.ts`. */
export interface ChannelRelay {
  readonly platform: ChannelPlatform;

  start(channelId: string): void;
  /** Re-apply a channel's settings: stop, then start. */
  restart(channelId: string): void;
  stop(channelId: string): void;
  stopAll(): void;

  status(channelId: string): ChannelRelayStatus | undefined;
  statuses(): ChannelRelayStatus[];

  /** Send a reply outside the inbound flow (an approved draft). */
  send(channel: Channel, chatId: string, text: string): Promise<void>;
  /** Verify a raw token before it is saved — the add dialog's Test button. */
  test(token: string): Promise<ChannelTestResult>;
  /** Find the chat to answer in (Telegram adopts the last sender, Slack the app's DM, …). */
  discover(channel: Channel): Promise<ChannelTestResult>;
}

export interface RelayOptions {
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /**
   * Fraction of the computed delay applied as ± jitter.
   *
   * Without it every relay for a platform reconnects in lockstep after an outage, which is exactly
   * the pattern that keeps a rate-limited API rate-limited. 20 % is enough to spread them out.
   */
  jitterRatio?: number;
  /** Injectable randomness, so backoff is deterministic in tests. */
  random?: () => number;
}

export const DEFAULT_BASE_BACKOFF_MS = 5_000;
/** The spec's ceiling: five seconds doubling to ten minutes. */
export const DEFAULT_MAX_BACKOFF_MS = 600_000;
export const DEFAULT_JITTER_RATIO = 0.2;

interface RelayEntry {
  channelId: string;
  phase: ChannelRelayPhase;
  attempts: number;
  /** Set once `stop()` was called: no new connection, no retries, no polling. */
  stopped: boolean;
  controller?: AbortController;
  retryTimer?: NodeJS.Timeout;
  pollingSince?: string;
  lastMessageAt?: string;
  lastError?: string;
  nextRetryAt?: string;
}
/** The lifecycle, shared. Subclasses supply the transport, not the retry policy. */
export abstract class BaseChannelRelay implements ChannelRelay {
  abstract readonly platform: ChannelPlatform;

  private readonly relays = new Map<string, RelayEntry>();
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRatio: number;
  private readonly random: () => number;

  constructor(
    protected readonly host: ChannelRelayHost,
    options: RelayOptions = {},
  ) {
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.jitterRatio = options.jitterRatio ?? DEFAULT_JITTER_RATIO;
    this.random = options.random ?? Math.random;
  }

  /** One connection's whole life. Return on a clean close, throw to be retried. */
  protected abstract runSession(session: RelaySession): Promise<void>;

  /** How to send a reply for this channel. Built per call: a rotated token must take effect. */
  protected abstract transportFor(channel: Channel): ChannelTransport;

  /** Platforms whose failure cannot be fixed by retrying stop the loop and say why. */
  protected isFatal(_error: unknown): boolean {
    return false;
  }

  /** A platform-specified wait (Telegram's `retry_after`), in milliseconds. */
  protected retryDelayOverrideMs(_error: unknown): number | undefined {
    return undefined;
  }

  /** Whether an abort — rather than a failure — ended the session. */
  protected isAbort(_error: unknown): boolean {
    return false;
  }

  abstract test(token: string): Promise<ChannelTestResult>;

  abstract discover(channel: Channel): Promise<ChannelTestResult>;

  async send(channel: Channel, chatId: string, text: string): Promise<void> {
    await this.transportFor(channel).sendMessage(chatId, text);
  }

  /**
   * Start a channel. Idempotent for a live loop; a loop that gave up (bad token, another
   * consumer) is re-armed, which is what re-saving the channel does.
   */
  start(channelId: string): void {
    const existing = this.relays.get(channelId);
    if (existing && !existing.stopped && existing.phase !== 'stopped') return;
    if (existing) this.clearTimers(existing);
    const entry: RelayEntry = { channelId, phase: 'connecting', attempts: 0, stopped: false };
    this.relays.set(channelId, entry);
    void this.loop(entry);
  }

  /** The name the wiring and the existing tests use for `start`. */
  watch(channelId: string): void {
    this.start(channelId);
  }

  stop(channelId: string): void {
    const entry = this.relays.get(channelId);
    if (!entry) return;
    this.relays.delete(channelId);
    entry.stopped = true;
    this.clearTimers(entry);
    entry.controller?.abort();
    delete entry.controller;
  }

  restart(channelId: string): void {
    this.stop(channelId);
    this.start(channelId);
  }

  stopAll(): void {
    for (const channelId of [...this.relays.keys()]) this.stop(channelId);
  }

  statuses(): ChannelRelayStatus[] {
    return [...this.relays.values()].map((entry) => this.describe(entry));
  }

  status(channelId: string): ChannelRelayStatus | undefined {
    const entry = this.relays.get(channelId);
    return entry ? this.describe(entry) : undefined;
  }

  // ── Internals ──

  private describe(entry: RelayEntry): ChannelRelayStatus {
    return {
      channelId: entry.channelId,
      phase: entry.phase,
      attempts: entry.attempts,
      ...defined('lastError', entry.lastError),
      ...defined('lastMessageAt', entry.lastMessageAt),
      ...defined('nextRetryAt', entry.nextRetryAt),
      ...defined('pollingSince', entry.pollingSince),
    };
  }

  private clearTimers(entry: RelayEntry): void {
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    delete entry.retryTimer;
  }

  /**
   * The retry loop. Runs until the entry is stopped; every exit path either schedules a retry or
   * leaves the entry in a terminal `stopped` phase.
   */
  private async loop(entry: RelayEntry): Promise<void> {
    if (entry.stopped) return;

    const channel = this.host.getChannel(entry.channelId);
    if (!channel) {
      // Deleted while we were waiting: nothing left to connect to.
      this.stop(entry.channelId);
      return;
    }
    if (!channel.enabled) {
      entry.phase = 'stopped';
      return;
    }
    if (channel.platform !== this.platform) {
      // A relay is only ever handed channels of its own platform; if one is not, that is a wiring
      // mistake worth showing rather than a connection to attempt.
      entry.phase = 'stopped';
      entry.lastError = `This is a ${channel.platform} channel; the ${this.platform} relay does not serve it.`;
      return;
    }

    const secret = this.host.resolveToken(channel);
    if (!secret) {
      entry.phase = 'stopped';
      entry.lastError = 'No bot token saved for this channel.';
      this.host.setChannelError(entry.channelId, entry.lastError);
      return;
    }

    const controller = new AbortController();
    entry.controller = controller;
    entry.phase = 'polling';
    entry.pollingSince ??= new Date().toISOString();

    try {
      await this.runSession({
        channel,
        secret,
        signal: controller.signal,
        healthy: () => this.markHealthy(entry),
        handled: () => {
          entry.lastMessageAt = new Date().toISOString();
        },
      });
    } catch (error) {
      if (entry.stopped || controller.signal.aborted || this.isAbort(error)) return;
      this.scheduleRetry(entry, error);
    }
  }

  /**
   * One clean pass: the connection works, so the row stops showing the last error.
   *
   * Only a completed pass resets the ladder — not a reconnect. A socket that opens and immediately
   * drops is still a failing relay, and resetting on connect would turn a crash loop into a busy
   * loop.
   */
  private markHealthy(entry: RelayEntry): void {
    if (entry.attempts === 0) return;
    entry.attempts = 0;
    delete entry.lastError;
    delete entry.nextRetryAt;
    this.host.setChannelError(entry.channelId, null);
  }

  private scheduleRetry(entry: RelayEntry, error: unknown): void {
    delete entry.controller;
    entry.attempts += 1;

    const message = error instanceof Error ? error.message : String(error);
    entry.lastError = message;
    this.host.setChannelError(entry.channelId, message);

    if (this.isFatal(error)) {
      entry.phase = 'stopped';
      return;
    }

    entry.phase = 'retrying';
    const delay = this.retryDelayOverrideMs(error) ?? this.backoffFor(entry.attempts);
    entry.nextRetryAt = new Date(Date.now() + delay).toISOString();

    entry.retryTimer = setTimeout(() => {
      delete entry.retryTimer;
      void this.loop(entry);
    }, delay);
    // Background timers must not keep the process (or a test run) alive. The cast keeps this
    // working under fake timers, which return their own handle.
    (entry.retryTimer as { unref?: () => void }).unref?.();
  }

  /** Exponential backoff with ± jitter, capped. */
  protected backoffFor(attempt: number): number {
    const raw = Math.min(this.baseBackoffMs * 2 ** (attempt - 1), this.maxBackoffMs);
    if (this.jitterRatio === 0) return raw;
    // `random()` in [0,1) → a multiplier in [1 - ratio, 1 + ratio).
    const spread = (this.random() * 2 - 1) * this.jitterRatio;
    return Math.max(0, Math.round(raw * (1 + spread)));
  }
}
