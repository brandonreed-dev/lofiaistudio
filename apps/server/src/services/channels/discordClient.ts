/**
 * discordClient.ts
 *
 * The narrow slice of Discord the relay drives: the REST calls plus the Gateway handshake.
 *
 * **Gateway, not webhooks.** Discord's Events API is a websocket the client opens *out* to
 * Discord, so a loopback build can receive messages without a public URL — the same reason Slack
 * uses Socket Mode.
 *
 * One thing must be enabled outside this app: the **Message Content intent**, in the Developer
 * Portal (Bot → Privileged Gateway Intents). Without it Discord delivers `MESSAGE_CREATE` events
 * with an **empty** `content`, and the relay would record blank turns. That failure is named rather
 * than silently ignored, because it looks exactly like "the bot works but never answers".
 *
 * An interface plus factories, like the other clients, so tests inject a fake socket and never
 * touch the network.
 */

import type { ChannelErrorCode } from '@lofiaistudio/shared';

/** The subset of the Gateway ops the relay acts on. */
export const DISCORD_OP = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
} as const;

/** What `GET /users/@me` reports about the bot. */
export interface DiscordIdentity {
  id: string;
  username: string;
}

/** One dispatch frame the relay cares about, flattened. */
export interface DiscordInboundMessage {
  /** Discord's snowflake id — what de-duplication keys on. */
  messageId: string;
  channelId: string;
  /** Channel name when the payload carries one (`READY` does, `MESSAGE_CREATE` does not). */
  channelName: string;
  text: string;
  authorId: string;
  /** True for our own posts and other bots: answering them would loop. */
  fromBot: boolean;
}

/** The websocket, narrowed to what the relay uses. */
export interface DiscordSocket {
  onMessage(handler: (frame: unknown) => void): () => void;
  onClose(handler: (error?: Error) => void): () => void;
  send(payload: Record<string, unknown>): Promise<void>;
  close(): void;
}

export interface DiscordApi {
  whoAmI(signal?: AbortSignal): Promise<DiscordIdentity>;
  /** `GET /gateway/bot` — the URL a shard connects to. */
  gatewayUrl(signal?: AbortSignal): Promise<string>;
  openSocket(url: string): Promise<DiscordSocket>;
  postMessage(channelId: string, text: string, signal?: AbortSignal): Promise<{ messageId: string }>;
  /** Text channels the bot can post in, across every guild it is in. */
  listTextChannels(signal?: AbortSignal): Promise<Array<{ id: string; name: string }>>;
}

/** A Discord failure with a stable code, so callers never string-match. */
export class DiscordApiError extends Error {
  constructor(
    message: string,
    readonly code: ChannelErrorCode,
  ) {
    super(message);
    this.name = 'DiscordApiError';
  }
}

/** Actionable advice for each failure code, shown under the message in the UI. */
export const DISCORD_ERROR_HINTS: Record<ChannelErrorCode, string> = {
  'invalid-token':
    'Discord refused the token. Copy it again from the Developer Portal → Bot → Reset Token, and make sure the bot is invited to your server.',
  'already-polling':
    'Discord closed the session and asked us to reconnect. If this repeats, another instance is running the same bot token.',
  'rate-limited': 'Discord is rate-limiting this bot. The relay backs off automatically.',
  'chat-not-found':
    'The bot cannot see that channel. Invite it to the server and give it permission to read and send messages.',
  'webhook-conflict':
    'The Message Content intent is off. Enable it in the Developer Portal (Bot → Privileged Gateway Intents), or messages arrive with no text.',
  unreachable: 'Could not reach discord.com. Check this machine’s internet connection or proxy settings.',
  timeout: 'Discord did not answer in time. This is usually a flaky connection — retrying is safe.',
  unknown: 'Discord returned an unexpected error. See the message above for the server’s own wording.',
};

/** Discord's `{ message, code }` envelope, or a transport failure, as a coded error. */
function discordFailure(message: string, status: number, code?: number): DiscordApiError {
  if (status === 401) return new DiscordApiError(`Discord refused the token (${message})`, 'invalid-token');
  if (status === 403) return new DiscordApiError(`Discord denied the request (${message})`, 'chat-not-found');
  if (status === 404) return new DiscordApiError(`Discord could not find that channel (${message})`, 'chat-not-found');
  if (status === 429) return new DiscordApiError('Discord is rate-limiting this bot.', 'rate-limited');
  return new DiscordApiError(`Discord error: ${message}${code ? ` (${code})` : ''}`, 'unknown');
}

/** Call the REST API and parse JSON, mapping every failure onto a code. */
async function rest<T>(
  baseUrl: string,
  path: string,
  token: string,
  init: RequestInit & { signal?: AbortSignal | null } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bot ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers as Record<string, string> | undefined),
      },
    });
  } catch (error) {
    throw new DiscordApiError(
      `Could not reach Discord: ${error instanceof Error ? error.message : String(error)}`,
      'unreachable',
    );
  }

  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw discordFailure(String(body.message ?? response.statusText), response.status, body.code as number | undefined);
  }
  return body as T;
}

/**
 * A Gateway websocket.
 *
 * `ws` is imported lazily (the relay tests never open one), and the socket is resolved only once it
 * is OPEN: `ws` throws synchronously on `send` while CONNECTING, and the first thing the relay
 * sends is `IDENTIFY`.
 */
async function connectSocket(url: string): Promise<DiscordSocket> {
  const { WebSocket } = await import('ws');
  const socket = new WebSocket(url);

  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', (error: Error) =>
      reject(new DiscordApiError(`Discord socket error: ${error.message}`, 'unreachable')),
    );
  });

  return {
    onMessage(handler) {
      const listener = (data: unknown) => {
        try {
          handler(JSON.parse(String(data)));
        } catch {
          // A frame we cannot parse is not worth dropping the socket over.
        }
      };
      socket.on('message', listener);
      return () => socket.off('message', listener);
    },
    onClose(handler) {
      const listener = (code: number, reason: Buffer) =>
        handler(new Error(`Discord socket closed (${code}${reason?.length ? `: ${reason.toString()}` : ''})`));
      socket.on('close', listener);
      return () => socket.off('close', listener);
    },
    send(payload) {
      return new Promise<void>((resolve, reject) => {
        socket.send(JSON.stringify(payload), (error) => (error ? reject(error) : resolve()));
      });
    },
    close() {
      socket.close();
    },
  };
}

export interface DiscordClientOptions {
  /** Bot token. */
  token: string;
  /** Overridable so a test can point at a local fake. */
  baseUrl?: string;
}

/**
 * The real client.
 *
 * Note: plain `fetch`, *not* `safeFetch` — the SSRF guard exists to vet user-supplied skill URLs;
 * this base URL is a constant.
 */
export function createDiscordClient(options: DiscordClientOptions): DiscordApi {
  const baseUrl = (options.baseUrl ?? 'https://discord.com/api/v10').replace(/\/$/, '');

  return {
    async whoAmI(signal) {
      const body = await rest<{ id: string; username: string }>(baseUrl, '/users/@me', options.token, {
        signal: signal ?? null,
      });
      return { id: String(body.id), username: String(body.username) };
    },
    async gatewayUrl(signal) {
      const body = await rest<{ url: string }>(baseUrl, '/gateway/bot', options.token, { signal: signal ?? null });
      // Discord returns a bare host; the socket path is what actually connects.
      return `${body.url}/?v=10&encoding=json`;
    },
    openSocket(url) {
      return connectSocket(url);
    },
    async postMessage(channelId, text, signal) {
      const body = await rest<{ id: string }>(baseUrl, `/channels/${channelId}/messages`, options.token, {
        method: 'POST',
        body: JSON.stringify({ content: text }),
        signal: signal ?? null,
      });
      return { messageId: String(body.id) };
    },
    async listTextChannels(signal) {
      const guilds = await rest<Array<{ id: string }>>(baseUrl, '/users/@me/guilds', options.token, {
        signal: signal ?? null,
      });
      const channels: Array<{ id: string; name: string }> = [];
      for (const guild of guilds) {
        const guildChannels = await rest<Array<{ id: string; name: string; type: number }>>(
          baseUrl,
          `/guilds/${guild.id}/channels`,
          options.token,
          { signal: signal ?? null },
        );
        // Type 0 is a text channel; voice/forum/category cannot take a plain message.
        for (const channel of guildChannels) {
          if (channel.type === 0) channels.push({ id: channel.id, name: channel.name });
        }
      }
      return channels;
    },
  };
}
