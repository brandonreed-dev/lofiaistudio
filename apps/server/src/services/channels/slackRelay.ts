/**
 * slackRelay.ts
 *
 * Slack's half of the channel relay: Socket Mode.
 *
 * The loop is a websocket rather than a poll, so `runSession` opens one connection and stays in it
 * until the socket closes. Slack's frames drive it:
 *
 * - `hello` — the connection works; that is the "healthy pass".
 * - `events_api` — an envelope carrying a message event. **It must be acknowledged within three
 *   seconds** or Slack redelivers it, so the ack goes out before the agent runs.
 * - `disconnect` — Slack is about to restart; closing lets the shared loop reconnect with backoff.
 *
 * Only `message` events with text are handled: Slack delivers our own posts back to us (filtered on
 * `bot_id`), plus edits and joins (`subtype`), and none of those is a conversation turn.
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
import { SLACK_ERROR_HINTS, SlackApiError, createSlackClient, type SlackApi, type SlackSocket } from './slackClient.js';

/** The host, plus Slack's second secret. */
export interface SlackRelayHost extends ChannelRelayHost {
  /** Slack's app-level token (`xapp-…`), decrypted; `''` when none is saved. */
  resolveAppToken(channel: Channel): string;
}

export interface SlackRelayOptions extends RelayOptions {
  /** Overridable so tests never touch the network. */
  createClient?: (botToken: string) => SlackApi;
}

/** Slack message subtypes that are not a conversation turn. */
const IGNORED_SUBTYPES = new Set([
  'bot_message',
  'message_changed',
  'message_deleted',
  'channel_join',
  'channel_leave',
  'channel_topic',
  'channel_purpose',
]);

export class SlackRelay extends BaseChannelRelay {
  readonly platform: ChannelPlatform = 'slack';
  private readonly createClient: (botToken: string) => SlackApi;

  constructor(host: SlackRelayHost, options: SlackRelayOptions = {}) {
    super(host, options);
    this.createClient = options.createClient ?? ((botToken) => createSlackClient({ token: botToken }));
  }

  private get slackHost(): SlackRelayHost {
    return this.host as SlackRelayHost;
  }

  protected override transportFor(channel: Channel): ChannelTransport {
    return this.transport(this.createClient(this.host.resolveToken(channel)));
  }

  /** Slack calls it `chat.postMessage`; the app's contract calls it `sendMessage`. */
  private transport(client: SlackApi): ChannelTransport {
    return {
      sendMessage: async (chatId, text, signal) => {
        const { ts } = await client.postMessage(chatId, text, signal);
        return { messageId: ts };
      },
    };
  }

  /**
   * Credential and configuration failures stop the loop.
   *
   * A revoked `xoxb-`/`xapp-` token, Socket Mode being off, or another client owning the socket all
   * need a human to change something in Slack's own settings; retrying only burns the rate limit
   * while the row says "retrying" instead of telling the user what to fix.
   */
  protected override isFatal(error: unknown): boolean {
    return (
      error instanceof SlackApiError &&
      (error.code === 'invalid-token' || error.code === 'webhook-conflict' || error.code === 'already-polling')
    );
  }

  protected override isAbort(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  /**
   * One socket, until it closes or Slack tells us to reconnect.
   *
   * The app token is required here and the bot token is not: `apps.connections.open` authenticates
   * the *app*, and a bot token in that call fails with `not_allowed_token_type`.
   */
  protected override async runSession(session: RelaySession): Promise<void> {
    const { channel, signal } = session;
    const appToken = this.slackHost.resolveAppToken(channel);
    if (!appToken) {
      throw new SlackApiError(
        'No app-level token saved. Socket Mode needs an `xapp-` token as well as the bot token.',
        'invalid-token',
      );
    }

    const client = this.createClient(session.secret);
    const url = await client.openSocketUrl(appToken, signal);
    const socket = await client.openSocket(url);

    try {
      await new Promise<void>((resolve, reject) => {
        const offMessage = socket.onMessage((frame) => {
          void this.handleFrame(channel, client, socket, frame, session).catch((error: unknown) => {
            // A frame that cannot be handled is recorded on the row but does not drop the socket:
            // one bad message must not take the channel down.
            this.host.setChannelError(channel.id, error instanceof Error ? error.message : String(error));
          });
        });
        const offClose = socket.onClose((error) => {
          offMessage();
          if (signal.aborted) resolve();
          else reject(error ?? new Error('Slack socket closed'));
        });
        signal.addEventListener('abort', () => {
          offClose();
          offMessage();
          socket.close();
          resolve();
        });
      });
    } finally {
      socket.close();
    }
  }

  /** Route one frame: ack events, ignore everything else, close on `disconnect`. */
  private async handleFrame(
    channel: Channel,
    client: SlackApi,
    socket: SlackSocket,
    frame: unknown,
    session: RelaySession,
  ): Promise<void> {
    const payload = frame as { type?: string; envelope_id?: string; payload?: Record<string, unknown> };

    if (payload.type === 'hello') {
      // The socket is open and authenticated: this is the healthy pass.
      session.healthy();
      return;
    }
    if (payload.type === 'disconnect') {
      // Slack is restarting the connection; closing lets the loop back off and reconnect.
      socket.close();
      return;
    }
    if (payload.type !== 'events_api' || !payload.envelope_id) return;

    // Ack first: Slack retries anything unacknowledged within three seconds, and the agent takes
    // longer than that.
    await socket.send({ envelope_id: payload.envelope_id });

    const message = toInbound(payload.payload);
    if (!message) return;

    const current = this.host.getChannel(channel.id);
    if (!current) return;
    await this.host.handleInbound(current, message, this.transport(client));
    session.handled();
  }

  async test(token: string): Promise<ChannelTestResult> {
    if (!token.trim()) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'Paste the bot token first.',
        hint: SLACK_ERROR_HINTS['invalid-token'],
      };
    }
    try {
      const identity = await this.createClient(token.trim()).authTest();
      return { success: true, identity: `@${identity.botName} on ${identity.teamName}` };
    } catch (error) {
      return failure(error);
    }
  }

  /**
   * Find a conversation to answer in.
   *
   * Unlike Telegram there is no "waiting update" to read: the app has to be *in* a conversation
   * already. This lists what the bot can see and adopts the first one, which is the DM somebody
   * opened with it or the channel it was invited to.
   */
  async discover(channel: Channel): Promise<ChannelTestResult> {
    const token = this.host.resolveToken(channel);
    if (!token) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'No bot token saved for this channel.',
        hint: SLACK_ERROR_HINTS['invalid-token'],
      };
    }

    try {
      const client = this.createClient(token);
      const identity = await client.authTest();
      const conversations = await client.listConversations();
      const first = conversations[0];
      if (!first) {
        return {
          success: false,
          code: 'chat-not-found',
          error: 'The app is not in any conversations yet.',
          hint: 'Send the app a direct message, or invite it to a channel, then run Discover again.',
        };
      }
      const label = `@${identity.botName} on ${identity.teamName}`;
      this.host.saveChannel(channel.id, { chatId: first.id, chatTitle: first.name, workspace: label });
      return { success: true, identity: label, chatId: first.id, chatTitle: first.name };
    } catch (error) {
      return failure(error);
    }
  }
}

/**
 * A Socket Mode `events_api` payload → the platform-neutral envelope, or `undefined` when it is not
 * a message worth answering (our own post, an edit, a join, or a message with no text).
 */
export function toInbound(payload: Record<string, unknown> | undefined): InboundMessage | undefined {
  const event = payload?.event as Record<string, unknown> | undefined;
  if (!event || event.type !== 'message') return undefined;
  if (typeof event.subtype === 'string' && IGNORED_SUBTYPES.has(event.subtype)) return undefined;
  // Our own replies come back as events; answering them would be a loop.
  if (typeof event.bot_id === 'string' && event.bot_id) return undefined;

  const text = typeof event.text === 'string' ? event.text : '';
  const chatId = typeof event.channel === 'string' ? event.channel : '';
  const messageId = typeof event.ts === 'string' ? event.ts : '';
  // Slack puts the conversation id where Telegram puts the chat title, so the id is what the
  // transcript can name. A nicer label arrives with `discover`.
  if (!text.trim() || !chatId || !messageId) return undefined;
  return { messageId, chatId, chatTitle: chatId, text };
}

/** A Slack failure as the panel's test result. */
function failure(error: unknown): ChannelTestResult {
  if (error instanceof SlackApiError) {
    return { success: false, code: error.code, error: error.message, hint: SLACK_ERROR_HINTS[error.code] };
  }
  return {
    success: false,
    code: 'unknown',
    error: error instanceof Error ? error.message : String(error),
    hint: SLACK_ERROR_HINTS.unknown,
  };
}
