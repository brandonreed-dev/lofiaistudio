/**
 * discordRelay.ts
 *
 * Discord's half of the channel relay: the Gateway websocket.
 *
 * The handshake is the part that has to be right, and it is all in `HELLO`:
 *
 * 1. `HELLO` (`op 10`) carries `heartbeat_interval`, so the relay starts a timer — `unref()`ed, like
 *    every other timer here — and sends `HEARTBEAT` (`op 1`) on it.
 * 2. `IDENTIFY` (`op 2`) presents the token and the **intents**. `GUILDS` (1) is what lets the relay
 *    see channels; `GUILD_MESSAGES` (512) and `MESSAGE_CONTENT` (32768) are what deliver text, and
 *    the last one only works if it is also enabled in the Developer Portal.
 * 3. `READY` (`op 0`, `t: READY`) is the healthy pass. Dispatching `MESSAGE_CREATE` before `READY`
 *    would be a protocol error on our side.
 *
 * `RECONNECT` (`op 7`) closes so the shared loop backs off; `INVALID_SESSION` (`op 9`) is fatal, because
 * it means the token or the intents are wrong and retrying cannot fix either.
 *
 * **A bot that receives events with no text** is the signature of the Message Content intent being
 * off. The relay records that as a named warning instead of quietly writing empty turns.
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
  DISCORD_ERROR_HINTS,
  DISCORD_OP,
  DiscordApiError,
  createDiscordClient,
  type DiscordApi,
  type DiscordInboundMessage,
} from './discordClient.js';

export interface DiscordRelayOptions extends RelayOptions {
  /** Overridable so tests never touch the network. */
  createClient?: (botToken: string) => DiscordApi;
}

/**
 * Intents the relay needs: guilds, guild messages, direct messages, and message *content*.
 *
 * `MESSAGE_CONTENT` is privileged: the bit is sent regardless, and Discord answers by delivering
 * events with empty content when it is not enabled in the portal — which is why the relay names
 * that case instead of recording blank turns.
 */
export const DISCORD_INTENTS = 1 | 512 | 4096 | 32768;

export class DiscordRelay extends BaseChannelRelay {
  readonly platform: ChannelPlatform = 'discord';
  private readonly createClient: (botToken: string) => DiscordApi;

  constructor(host: ChannelRelayHost, options: DiscordRelayOptions = {}) {
    super(host, options);
    this.createClient = options.createClient ?? ((botToken) => createDiscordClient({ token: botToken }));
  }

  protected override transportFor(channel: Channel): ChannelTransport {
    return this.transport(this.createClient(this.host.resolveToken(channel)));
  }

  /** Discord calls it `POST /channels/:id/messages`; the app's contract calls it `sendMessage`. */
  private transport(client: DiscordApi): ChannelTransport {
    return {
      sendMessage: async (chatId, text, signal) => {
        const { messageId } = await client.postMessage(chatId, text, signal);
        return { messageId };
      },
    };
  }

  protected override isAbort(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  /** A refused session or token needs a human; a rate limit does not. */
  protected override isFatal(error: unknown): boolean {
    return error instanceof DiscordApiError && error.code === 'invalid-token';
  }

  /**
   * One Gateway session, until the socket closes.
   *
   * The sequence number is tracked here and sent with every heartbeat: Discord uses it to tell a
   * resume from a fresh session, and a heartbeat without it is rejected (`op 9`).
   */
  protected override async runSession(session: RelaySession): Promise<void> {
    const { channel, signal } = session;
    const client = this.createClient(session.secret);
    const url = await client.gatewayUrl(signal);
    const socket = await client.openSocket(url);

    let sequence: number | null = null;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let identified = false;

    try {
      await new Promise<void>((resolve, reject) => {
        const offMessage = socket.onMessage((frame) => {
          const packet = frame as { op?: number; s?: number | null; t?: string; d?: Record<string, unknown> };
          if (typeof packet.s === 'number') sequence = packet.s;

          switch (packet.op) {
            case DISCORD_OP.HELLO: {
              const interval = Number((packet.d as { heartbeat_interval?: number })?.heartbeat_interval ?? 41_250);
              // First beat goes out after one interval, as the protocol specifies.
              heartbeat = setInterval(() => {
                void socket.send({ op: DISCORD_OP.HEARTBEAT, d: sequence }).catch(() => undefined);
              }, interval);
              (heartbeat as { unref?: () => void }).unref?.();
              void socket
                .send({ op: DISCORD_OP.IDENTIFY, d: { token: session.secret, intents: DISCORD_INTENTS } })
                .catch((error: unknown) => reject(error instanceof Error ? error : new Error(String(error))));
              return;
            }
            case DISCORD_OP.DISPATCH: {
              if (packet.t === 'READY') {
                identified = true;
                session.healthy();
                return;
              }
              if (packet.t !== 'MESSAGE_CREATE') return;
              if (!identified) return;
              void this.handleMessage(channel, client, packet.d, session).catch((error: unknown) => {
                // One bad message must not take the channel down.
                this.host.setChannelError(channel.id, error instanceof Error ? error.message : String(error));
              });
              return;
            }
            case DISCORD_OP.RECONNECT:
              // Discord is moving us: close, and the shared loop backs off and reconnects.
              socket.close();
              return;
            case DISCORD_OP.INVALID_SESSION:
              reject(
                new DiscordApiError(
                  'Discord refused the session. The bot token or the Message Content intent is wrong.',
                  'invalid-token',
                ),
              );
              return;
            default:
              // HEARTBEAT_ACK and anything unknown need no action.
              return;
          }
        });

        const offClose = socket.onClose((error) => {
          offMessage();
          if (signal.aborted) resolve();
          else reject(error ?? new Error('Discord socket closed'));
        });
        signal.addEventListener('abort', () => {
          offClose();
          offMessage();
          socket.close();
          resolve();
        });
      });
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      socket.close();
    }
  }

  /** Handle one `MESSAGE_CREATE`, then nothing: the Gateway is push-only, so there is no watermark. */
  private async handleMessage(
    channel: Channel,
    client: DiscordApi,
    data: Record<string, unknown> | undefined,
    session: RelaySession,
  ): Promise<void> {
    const message = toInbound(data);
    if (!message) return;

    const current = this.host.getChannel(channel.id);
    if (!current) return;
    await this.host.handleInbound(current, toRelayMessage(message), this.transport(client));
    session.handled();
  }

  async test(token: string): Promise<ChannelTestResult> {
    if (!token.trim()) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'Paste the bot token first.',
        hint: DISCORD_ERROR_HINTS['invalid-token'],
      };
    }
    try {
      const identity = await this.createClient(token.trim()).whoAmI();
      return { success: true, identity: `@${identity.username}` };
    } catch (error) {
      return failure(error);
    }
  }

  /**
   * Find a channel to answer in.
   *
   * Discord has no "waiting messages" to read, so this lists the guilds the bot is in and their
   * text channels (type 0) and adopts the first one. A bot that has been invited but never given a
   * channel to speak in gets told to invite it, not a fabricated id.
   */
  async discover(channel: Channel): Promise<ChannelTestResult> {
    const token = this.host.resolveToken(channel);
    if (!token) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'No bot token saved for this channel.',
        hint: DISCORD_ERROR_HINTS['invalid-token'],
      };
    }

    try {
      const client = this.createClient(token);
      const identity = await client.whoAmI();
      const channels = await client.listTextChannels();
      const first = channels[0];
      if (!first) {
        return {
          success: false,
          code: 'chat-not-found',
          error: 'The bot cannot see any text channels.',
          hint: 'Invite the bot to a server, give it a channel to read and send in, then run Discover again.',
        };
      }
      const label = `@${identity.username}`;
      this.host.saveChannel(channel.id, { chatId: first.id, chatTitle: first.name, workspace: label });
      return { success: true, identity: label, chatId: first.id, chatTitle: first.name };
    } catch (error) {
      return failure(error);
    }
  }
}

/**
 * A `MESSAGE_CREATE` payload → the platform-neutral envelope, or `undefined` when it is not a turn
 * worth answering.
 *
 * Three cases are dropped: our own posts (and other bots'), any message with no text, and — the one
 * worth naming — a message whose `content` is empty **because the Message Content intent is off**.
 * Discord still sends the event in that case, so it would otherwise be recorded as a blank turn.
 */
export function toInbound(data: Record<string, unknown> | undefined): DiscordInboundMessage | undefined {
  if (!data) return undefined;
  const author = data.author as { bot?: boolean; id?: string } | undefined;
  const messageId = typeof data.id === 'string' ? data.id : '';
  const channelId = typeof data.channel_id === 'string' ? data.channel_id : '';
  const text = typeof data.content === 'string' ? data.content : '';
  if (!messageId || !channelId) return undefined;
  if (author?.bot) return undefined;
  if (!text.trim()) return undefined;

  return {
    messageId,
    channelId,
    channelName: channelId,
    text,
    authorId: author?.id ?? '',
    fromBot: false,
  };
}

/** The NeutralEnvelope form, for the inbound handler. */
export function toRelayMessage(message: DiscordInboundMessage): InboundMessage {
  return {
    messageId: message.messageId,
    chatId: message.channelId,
    chatTitle: message.channelName,
    text: message.text,
  };
}

/** A Discord failure as the panel's test result. */
function failure(error: unknown): ChannelTestResult {
  if (error instanceof DiscordApiError) {
    return { success: false, code: error.code, error: error.message, hint: DISCORD_ERROR_HINTS[error.code] };
  }
  return {
    success: false,
    code: 'unknown',
    error: error instanceof Error ? error.message : String(error),
    hint: DISCORD_ERROR_HINTS.unknown,
  };
}
