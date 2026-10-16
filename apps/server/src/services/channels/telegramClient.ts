/**
 * telegramClient.ts
 *
 * The narrow slice of the Telegram Bot API the relay drives.
 *
 * Deliberately an interface plus a factory rather than a class with `fetch`
 * baked in: the relay is tested against a fake `TelegramApi`, so no test ever
 * touches the network.
 *
 * Transport is **long polling** (`getUpdates`), not a webhook — the app binds to
 * loopback and has no public URL for Telegram to call back to.
 *
 * Note: outbound calls use plain `fetch`, *not* `safeFetch`. The SSRF guard
 * exists to vet user-supplied skill URLs; this base URL is a constant (and tests
 * point it at a local fake, which the guard would rightly refuse).
 */

import type { ChannelErrorCode } from '@lofiaistudio/shared';

/** Bot identity, as `getMe` reports it. */
export interface TelegramBotInfo {
  id: number;
  username: string;
  firstName: string;
  canJoinGroups: boolean;
  canReadAllGroupMessages: boolean;
}

/**
 * One inbound message, flattened from a Telegram `Update`. Only the fields the
 * relay needs survive — the raw payload is never stored.
 */
export interface TelegramInboundMessage {
  updateId: number;
  /** Platform message id; used to ignore echoes of our own posts. */
  messageId: number;
  chatId: string;
  chatTitle: string;
  chatType: string;
  fromName: string;
  text: string;
  /** ISO timestamp from the platform. */
  date: string;
}

export interface TelegramApi {
  getMe(signal?: AbortSignal): Promise<TelegramBotInfo>;
  /**
   * Long poll for updates. `timeoutSeconds` 0 returns immediately (used by the
   * "discover chat" action, which must not hold a request open).
   */
  getUpdates(offset: number, timeoutSeconds: number, signal?: AbortSignal): Promise<TelegramInboundMessage[]>;
  sendMessage(chatId: string, text: string, signal?: AbortSignal): Promise<{ messageId: number }>;
  /** Clears any webhook, which would otherwise stop `getUpdates` from working. */
  deleteWebhook(signal?: AbortSignal): Promise<void>;
}

/** A Telegram failure with a stable code, so callers never string-match. */
export class TelegramApiError extends Error {
  constructor(
    message: string,
    readonly code: ChannelErrorCode,
    /** Present for `rate-limited`; seconds Telegram asked us to wait. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }
}

/** Actionable advice for each failure code, shown under the message in the UI. */
export const TELEGRAM_ERROR_HINTS: Record<ChannelErrorCode, string> = {
  'invalid-token':
    'Telegram refused the token. Copy it again from @BotFather (it looks like 123456789:AAH…) — it does not change unless you revoke it.',
  'already-polling':
    'Another process is already polling this bot. Telegram allows only one getUpdates consumer per token — stop the other app, or use a second bot.',
  'rate-limited': 'Telegram is rate-limiting this bot. The relay backs off automatically; wait a moment and try again.',
  'chat-not-found': 'The bot has no access to that chat. Send the bot a message first, or add it to the group/channel.',
  'webhook-conflict':
    'A webhook is set for this bot, which blocks long polling. Clear it in @BotFather (or the relay does it on start).',
  unreachable: 'Could not reach api.telegram.org. Check this machine’s internet connection or proxy settings.',
  timeout: 'Telegram did not answer in time. This is usually a flaky connection — retrying is safe.',
  unknown: 'Telegram returned an unexpected error. See the message above for the server’s own wording.',
};

/** Telegram's error envelope for a failed call. */
interface TelegramErrorBody {
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

/**
 * Turn a Telegram error response (or a transport failure) into a typed error.
 *
 * The `409` case is the one worth calling out: it means *another poller*, not a
 * bad token — reporting it as "invalid token" sends the user to @BotFather for
 * nothing.
 */
export function normalizeTelegramError(status: number, body: TelegramErrorBody | undefined): TelegramApiError {
  const description = body?.description ?? `Telegram request failed with ${status}`;
  const lower = description.toLowerCase();
  const retryAfter = body?.parameters?.retry_after;
  // Telegram sometimes answers HTTP 200 with `ok:false`, so the body's own
  // `error_code` is authoritative when it is present.
  const effective = typeof body?.error_code === 'number' ? body.error_code : status;

  if (effective === 401) return new TelegramApiError(description, 'invalid-token');
  if (effective === 409) return new TelegramApiError(description, 'already-polling');
  if (effective === 429) return new TelegramApiError(description, 'rate-limited', retryAfter);
  if (lower.includes('webhook') && lower.includes('active')) {
    return new TelegramApiError(description, 'webhook-conflict');
  }
  if (lower.includes('chat not found') || lower.includes('bot was blocked') || lower.includes('not enough rights')) {
    return new TelegramApiError(description, 'chat-not-found');
  }
  return new TelegramApiError(description, 'unknown');
}

/** Raised when the caller aborted the call on purpose (a clean stop, not a failure). */
export class TelegramAbortError extends Error {
  constructor() {
    super('Telegram request aborted');
    this.name = 'TelegramAbortError';
  }
}

/** The update kinds the relay consumes. */
const CONSUMED_UPDATE_KEYS = ['message', 'channel_post'] as const;

interface TelegramRawMessage {
  message_id?: number;
  date?: number;
  text?: string;
  caption?: string;
  chat?: { id?: number | string; title?: string; type?: string; first_name?: string; username?: string };
  from?: { is_bot?: boolean; first_name?: string; username?: string; title?: string };
  sender_chat?: { id?: number | string; title?: string };
}

interface TelegramRawUpdate {
  update_id?: number;
  message?: TelegramRawMessage;
  channel_post?: TelegramRawMessage;
}

/** Human-readable chat label: a title, then a name, then a @username. */
export function chatTitleOf(message: TelegramRawMessage): string {
  const chat = message.chat ?? {};
  const from = message.from ?? {};
  return (
    chat.title?.trim() ||
    [from.first_name, from.title].filter(Boolean).join(' ').trim() ||
    chat.username?.trim() ||
    message.sender_chat?.title?.trim() ||
    String(chat.id ?? '')
  );
}

/** Who sent it, or the chat itself for a channel post (which carries no `from`). */
export function fromNameOf(message: TelegramRawMessage): string {
  const from = message.from ?? {};
  return (
    from.first_name?.trim() ||
    from.title?.trim() ||
    from.username?.trim() ||
    message.sender_chat?.title?.trim() ||
    // A channel post has no `from` at all — the channel is the author.
    chatTitleOf(message) ||
    'unknown'
  );
}

/**
 * Flatten Telegram `Update[]` into the messages the relay acts on.
 *
 * Only `message` and `channel_post` are consumed. Edited posts are ignored on
 * purpose: replying to an edit would answer the same thought twice. Non-message
 * updates (reactions, joins, callbacks) and media with no text are dropped.
 */
export function parseUpdates(raw: unknown): TelegramInboundMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: TelegramInboundMessage[] = [];

  for (const entry of raw as TelegramRawUpdate[]) {
    const updateId = entry?.update_id;
    if (typeof updateId !== 'number') continue;

    for (const key of CONSUMED_UPDATE_KEYS) {
      const message = entry[key];
      if (!message) continue;
      // Our own posts are skipped: a channel the bot administers echoes them back.
      if (message.from?.is_bot) continue;
      const chatId = message.chat?.id;
      const messageId = message.message_id;
      const text = (message.text ?? message.caption ?? '').trim();
      // Nothing to answer (a sticker, a join notice, a media post with no caption).
      if (chatId === undefined || messageId === undefined || !text) continue;

      out.push({
        updateId,
        messageId,
        chatId: String(chatId),
        chatTitle: chatTitleOf(message),
        chatType: message.chat?.type ?? 'private',
        fromName: fromNameOf(message),
        text,
        date: new Date((message.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      });
      break;
    }
  }

  return out;
}

/** Telegram's success envelope. */
interface TelegramOkBody<T> {
  ok?: boolean;
  result?: T;
}

interface TelegramMeResult {
  id?: number;
  username?: string;
  first_name?: string;
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
}

interface TelegramSentMessage {
  message_id?: number;
}

const DEFAULT_BASE_URL = 'https://api.telegram.org';
const DEFAULT_TIMEOUT_MS = 15_000;
/** Extra grace on top of the long-poll window before our own request times out. */
const POLL_GRACE_MS = 10_000;

export interface TelegramClientOptions {
  token: string;
  /** Overridable for tests (which point it at a local fake). */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Request timeout for the short calls (`getMe`, `sendMessage`, `deleteWebhook`). */
  timeoutMs?: number;
}

/**
 * Build a `TelegramApi` bound to one bot token.
 *
 * Every call is bounded: short calls by `timeoutMs`, `getUpdates` by its own poll
 * window plus a grace period. The caller's `AbortSignal` is honoured and surfaces
 * as {@link TelegramAbortError}, so the relay can tell "we are shutting down"
 * apart from "Telegram is down".
 */
export function createTelegramClient(options: TelegramClientOptions): TelegramApi {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? fetch;
  const shortTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const call = async <T>(
    method: string,
    payload: Record<string, unknown>,
    signal?: AbortSignal,
    timeoutMs = shortTimeoutMs,
  ): Promise<T> => {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await doFetch(`${baseUrl}/bot${options.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => undefined)) as
        (TelegramOkBody<T> & TelegramErrorBody) | undefined;

      if (!response.ok || body?.ok === false) throw normalizeTelegramError(response.status, body);
      if (!body || typeof body !== 'object') {
        throw new TelegramApiError('Telegram returned a response we could not read', 'unknown');
      }
      return body.result as T;
    } catch (error) {
      if (error instanceof TelegramApiError) throw error;
      // The caller stopped us on purpose: a clean stop, not a failure.
      if (signal?.aborted) throw new TelegramAbortError();
      if (timedOut || (error as Error)?.name === 'AbortError') {
        throw new TelegramApiError('Telegram did not answer in time', 'timeout');
      }
      throw new TelegramApiError((error as Error)?.message ?? 'Could not reach Telegram', 'unreachable');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  return {
    async getMe(signal) {
      const me = await call<TelegramMeResult>('getMe', {}, signal);
      return {
        id: me?.id ?? 0,
        username: me?.username ?? '',
        firstName: me?.first_name ?? '',
        canJoinGroups: me?.can_join_groups ?? false,
        canReadAllGroupMessages: me?.can_read_all_group_messages ?? false,
      };
    },

    async getUpdates(offset, timeoutSeconds, signal) {
      const raw = await call<unknown[]>(
        'getUpdates',
        { offset, timeout: timeoutSeconds, allowed_updates: [...CONSUMED_UPDATE_KEYS] },
        signal,
        timeoutSeconds * 1000 + POLL_GRACE_MS,
      );
      return parseUpdates(raw);
    },

    async sendMessage(chatId, text, signal) {
      // No `parse_mode`: Telegram would otherwise treat `<`/`&` in model output
      // as markup, so plain text is both simpler and safer.
      const sent = await call<TelegramSentMessage>('sendMessage', { chat_id: chatId, text }, signal);
      return { messageId: sent?.message_id ?? 0 };
    },

    async deleteWebhook(signal) {
      await call<boolean>('deleteWebhook', { drop_pending_updates: false }, signal);
    },
  };
}
