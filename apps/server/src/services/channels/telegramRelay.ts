/**
 * telegramRelay.ts
 *
 * Telegram's half of the channel relay.
 *
 * The platform-specific parts: one long poll of `getUpdates` per session, `sendMessage` as the
 * transport, and the two failures that are not worth retrying because hammering makes them worse:
 *
 *  - `invalid-token` — the token was revoked; the user has to paste a new one.
 *  - `already-polling` — Telegram allows exactly **one** `getUpdates` consumer per bot token, so a
 *    second consumer means another process owns this bot.
 *
 * Backoff, jitter, status and teardown live in `BaseChannelRelay` (see `relay.ts`), so this file is
 * only what is genuinely Telegram's.
 */

import type { Channel, ChannelPlatform, ChannelTestResult } from '@lofiaistudio/shared';
import {
  BaseChannelRelay,
  type ChannelRelayHost,
  type ChannelTransport,
  type InboundMessage,
  type RelayOptions,
  type RelaySession,
} from './relay.js';
import {
  TelegramAbortError,
  TelegramApiError,
  createTelegramClient,
  type TelegramApi,
  type TelegramInboundMessage,
} from './telegramClient.js';

/** Telegram's name for the shared host contract (kept so existing imports still read well). */
export type RelayHost = ChannelRelayHost;

export interface TelegramRelayOptions extends RelayOptions {
  /** Long-poll window handed to Telegram. */
  pollTimeoutSeconds?: number;
  /** Overridable so tests never touch the network. */
  createClient?: (token: string) => TelegramApi;
  /** The service's richer "which bot is this" check, for the add dialog's Test button. */
  testToken?: (token: string) => Promise<ChannelTestResult>;
}

const DEFAULT_POLL_TIMEOUT_SECONDS = 30;

/** Codes that retrying cannot fix, so the loop stops and says why. */
const FATAL_CODES = new Set(['invalid-token', 'already-polling']);

export class TelegramRelay extends BaseChannelRelay {
  readonly platform: ChannelPlatform = 'telegram';
  private readonly pollTimeoutSeconds: number;
  private readonly createClient: (token: string) => TelegramApi;
  private readonly testToken: ((token: string) => Promise<ChannelTestResult>) | undefined;

  constructor(host: ChannelRelayHost, options: TelegramRelayOptions = {}) {
    super(host, options);
    this.pollTimeoutSeconds = options.pollTimeoutSeconds ?? DEFAULT_POLL_TIMEOUT_SECONDS;
    this.createClient = options.createClient ?? ((token) => createTelegramClient({ token }));
    this.testToken = options.testToken;
  }

  protected override isFatal(error: unknown): boolean {
    return error instanceof TelegramApiError && FATAL_CODES.has(error.code);
  }

  protected override retryDelayOverrideMs(error: unknown): number | undefined {
    // Honour Telegram's own `retry_after` when it sent one, rather than our own ladder.
    return error instanceof TelegramApiError && error.retryAfterSeconds !== undefined
      ? error.retryAfterSeconds * 1000
      : undefined;
  }

  protected override isAbort(error: unknown): boolean {
    return error instanceof TelegramAbortError;
  }

  protected override transportFor(channel: Channel): ChannelTransport {
    return this.createClient(this.host.resolveToken(channel));
  }

  /**
   * One connection: clear any webhook, then long-poll until the session is aborted.
   *
   * A webhook silently blocks `getUpdates`, so it is cleared once per connection rather than once
   * per poll.
   */
  protected override async runSession(session: RelaySession): Promise<void> {
    const { signal, channel } = session;
    const api = this.createClient(session.secret);
    await api.deleteWebhook(signal);
    if (signal.aborted) return;

    while (!signal.aborted) {
      const offset = (this.host.getChannel(channel.id)?.lastUpdateId ?? 0) + 1;
      const updates = await api.getUpdates(offset, this.pollTimeoutSeconds, signal);
      if (signal.aborted) return;

      for (const update of updates) {
        if (signal.aborted) return;
        await this.handleUpdate(channel, api, update, session);
      }

      // A complete window means the connection is healthy again.
      session.healthy();
    }
  }

  /** Handle one update, then advance the watermark. */
  private async handleUpdate(
    channel: Channel,
    api: TelegramApi,
    update: TelegramInboundMessage,
    session: RelaySession,
  ): Promise<void> {
    const current = this.host.getChannel(channel.id);
    if (!current) return;

    // Handle first (record + reply), then advance: if the process dies in between, the inbound
    // de-duplication stops the redelivery being answered twice.
    await this.host.handleInbound(current, toInbound(update), api);
    this.host.saveChannel(channel.id, { lastUpdateId: update.updateId });
    session.handled();
  }

  async test(token: string): Promise<ChannelTestResult> {
    if (!this.testToken) {
      return { success: false, code: 'unknown', error: 'Token testing is not configured for this relay.' };
    }
    return this.testToken(token);
  }

  /**
   * Adopt the chat of the newest waiting message: a bot cannot start a conversation, so the only
   * way to learn the chat id is for somebody to message it first.
   *
   * The relay must be paused first — Telegram allows one `getUpdates` consumer per token, and a
   * second one earns a 409 that reads like a broken token (`withRelayPaused` in `index.ts`).
   */
  async discover(channel: Channel): Promise<ChannelTestResult> {
    const token = this.host.resolveToken(channel);
    if (!token) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'No bot token saved for this channel.',
        hint: 'Paste the token from @BotFather, then try again.',
      };
    }

    try {
      const api = this.createClient(token);
      const me = await api.getMe();
      const updates = await api.getUpdates(0, 0);
      const latest = updates[updates.length - 1];
      if (!latest) {
        return {
          success: false,
          code: 'chat-not-found',
          error: 'No messages waiting for this bot.',
          hint: 'Open Telegram, send your bot a message, then run Discover again.',
        };
      }
      const identity = me.username ? `@${me.username}` : me.firstName || 'connected';
      this.host.saveChannel(channel.id, {
        chatId: latest.chatId,
        chatTitle: latest.chatTitle,
        workspace: identity,
      });
      return { success: true, identity, chatId: latest.chatId, chatTitle: latest.chatTitle };
    } catch (error) {
      return discoverFailure(error);
    }
  }
}

/** Telegram's update → the platform-neutral envelope the inbound handler takes. */
export function toInbound(update: TelegramInboundMessage): InboundMessage {
  return {
    messageId: String(update.messageId),
    chatId: update.chatId,
    chatTitle: update.chatTitle,
    text: update.text,
    cursor: update.updateId,
  };
}

/** A Telegram failure as the panel's test result. */
function discoverFailure(error: unknown): ChannelTestResult {
  if (error instanceof TelegramApiError) {
    return { success: false, code: error.code, error: error.message };
  }
  return { success: false, code: 'unknown', error: error instanceof Error ? error.message : String(error) };
}
