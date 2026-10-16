/**
 * telegramRelay.ts
 *
 * One long-polling loop per enabled channel.
 *
 * Telegram has no way to push to a loopback server, so the relay long-polls
 * `getUpdates` (a 30 s window) and handles whatever arrives. The shape is lifted
 * from `imapWatcher`: a fresh connection and a fresh token on every attempt,
 * exponential backoff with a cap, and a hard stop for failures that retrying
 * cannot fix.
 *
 * Two failures stop the loop instead of retrying, because hammering makes them
 * worse and neither is a network problem:
 *
 *  - `invalid-token` — the token was revoked; the user has to paste a new one.
 *  - `already-polling` — Telegram allows exactly **one** `getUpdates` consumer
 *    per bot token, so a second consumer means another process owns this bot.
 *
 * The `update_id` watermark is persisted after each handled update, and the
 * inbound handler de-duplicates on the platform message id, so a restart between
 * "replied" and "watermark saved" cannot answer the same message twice.
 */

import type { Channel, ChannelRelayPhase, ChannelRelayStatus } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import {
  TelegramAbortError,
  TelegramApiError,
  createTelegramClient,
  type TelegramApi,
  type TelegramInboundMessage,
} from './telegramClient.js';

/** Everything the relay needs from the rest of the app. */
export interface RelayHost {
  getChannel(channelId: string): Channel | null;
  /** Persist a patch (chat id, watermark, timestamps). */
  saveChannel(channelId: string, patch: Partial<Channel>): void;
  /** Record or clear the transport error the channel row shows (`null` clears). */
  setChannelError(channelId: string, message: string | null): void;
  /** Decrypt the channel's bot token; `''` when none is saved. */
  resolveToken(channel: Channel): string;
  /** Record the inbound message and reply (or hold a draft) per the behaviour. */
  handleInbound(channel: Channel, message: TelegramInboundMessage, api: TelegramApi): Promise<void>;
}

export interface RelayOptions {
  /** Long-poll window handed to Telegram. */
  pollTimeoutSeconds?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Overridable so tests never touch the network. */
  createClient?: (token: string) => TelegramApi;
}

const DEFAULT_POLL_TIMEOUT_SECONDS = 30;
const DEFAULT_BASE_BACKOFF_MS = 5_000;
const DEFAULT_MAX_BACKOFF_MS = 60_000;

/** Codes that retrying cannot fix, so the loop stops and says why. */
const FATAL_CODES = new Set(['invalid-token', 'already-polling']);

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

export class TelegramRelay {
  private readonly relays = new Map<string, RelayEntry>();
  private readonly pollTimeoutSeconds: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly createClient: (token: string) => TelegramApi;

  constructor(
    private readonly host: RelayHost,
    options: RelayOptions = {},
  ) {
    this.pollTimeoutSeconds = options.pollTimeoutSeconds ?? DEFAULT_POLL_TIMEOUT_SECONDS;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
    this.createClient = options.createClient ?? ((token) => defaultClientFactory(token));
  }

  /**
   * Start polling a channel. Idempotent for a live loop; a loop that gave up
   * (bad token, another poller) is re-armed, which is what re-saving does.
   */
  watch(channelId: string): void {
    const existing = this.relays.get(channelId);
    if (existing && !existing.stopped && existing.phase !== 'stopped') return;
    if (existing) this.clearTimers(existing);
    const entry: RelayEntry = { channelId, phase: 'connecting', attempts: 0, stopped: false };
    this.relays.set(channelId, entry);
    void this.loop(entry);
  }

  /** Stop polling and abort the in-flight long poll. */
  stop(channelId: string): void {
    const entry = this.relays.get(channelId);
    if (!entry) return;
    this.relays.delete(channelId);
    entry.stopped = true;
    this.clearTimers(entry);
    entry.controller?.abort();
    delete entry.controller;
  }

  /** Restart with the channel's current settings (used after an update). */
  restart(channelId: string): void {
    this.stop(channelId);
    this.watch(channelId);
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
   * The poll loop. Runs until the entry is stopped; every exit path either
   * schedules a retry or leaves the entry in a terminal `stopped` phase.
   */
  private async loop(entry: RelayEntry): Promise<void> {
    if (entry.stopped) return;

    const channel = this.host.getChannel(entry.channelId);
    if (!channel) {
      // Deleted while we were waiting: nothing left to poll.
      this.stop(entry.channelId);
      return;
    }
    if (!channel.enabled) {
      entry.phase = 'stopped';
      return;
    }

    const token = this.host.resolveToken(channel);
    if (!token) {
      entry.phase = 'stopped';
      entry.lastError = 'No bot token saved for this channel.';
      this.host.setChannelError(entry.channelId, entry.lastError);
      return;
    }

    const controller = new AbortController();
    entry.controller = controller;

    try {
      const api = this.createClient(token);
      // A webhook silently blocks getUpdates, so clear it once per connection.
      await api.deleteWebhook(controller.signal);
      if (entry.stopped) return;

      entry.phase = 'polling';
      entry.pollingSince = new Date().toISOString();

      while (!entry.stopped) {
        const offset = (this.host.getChannel(entry.channelId)?.lastUpdateId ?? 0) + 1;
        const updates = await api.getUpdates(offset, this.pollTimeoutSeconds, controller.signal);
        if (entry.stopped) return;

        for (const update of updates) {
          if (entry.stopped) return;
          await this.handleUpdate(entry, api, update);
        }

        // A clean window means the connection is healthy again.
        if (entry.attempts > 0) {
          entry.attempts = 0;
          delete entry.lastError;
          delete entry.nextRetryAt;
          this.host.setChannelError(entry.channelId, null);
        }
      }
    } catch (error) {
      if (entry.stopped || error instanceof TelegramAbortError) return;
      this.scheduleRetry(entry, error);
    }
  }

  /** Handle one update, then advance the watermark. */
  private async handleUpdate(entry: RelayEntry, api: TelegramApi, update: TelegramInboundMessage): Promise<void> {
    const channel = this.host.getChannel(entry.channelId);
    if (!channel) return;

    // Handle first (record + reply), then advance: if the process dies in
    // between, the inbound de-duplication stops the redelivery being answered
    // twice.
    await this.host.handleInbound(channel, update, api);
    this.host.saveChannel(entry.channelId, { lastUpdateId: update.updateId });
    entry.lastMessageAt = new Date().toISOString();
  }

  private scheduleRetry(entry: RelayEntry, error: unknown): void {
    delete entry.controller;
    entry.attempts += 1;

    const code = error instanceof TelegramApiError ? error.code : 'unknown';
    const message = error instanceof Error ? error.message : String(error);
    entry.lastError = message;
    this.host.setChannelError(entry.channelId, message);

    if (FATAL_CODES.has(code)) {
      entry.phase = 'stopped';
      return;
    }

    entry.phase = 'retrying';
    // Honour Telegram's own `retry_after` when it sent one; otherwise back off.
    const requested = error instanceof TelegramApiError ? error.retryAfterSeconds : undefined;
    const backoff = Math.min(this.baseBackoffMs * 2 ** (entry.attempts - 1), this.maxBackoffMs);
    const delay = requested ? requested * 1000 : backoff;
    entry.nextRetryAt = new Date(Date.now() + delay).toISOString();

    entry.retryTimer = setTimeout(() => {
      delete entry.retryTimer;
      void this.loop(entry);
    }, delay);
    // Background timers must not keep the process (or a test run) alive. The
    // cast keeps this working under fake timers, which return their own handle.
    (entry.retryTimer as { unref?: () => void }).unref?.();
  }
}

/** The real client, built lazily so importing the relay never needs network. */
function defaultClientFactory(token: string): TelegramApi {
  return createTelegramClient({ token });
}
