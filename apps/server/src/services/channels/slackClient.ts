/**
 * slackClient.ts
 *
 * The narrow slice of Slack the relay drives.
 *
 * **Socket Mode, not Events API.** The app binds to loopback and has no public URL for Slack to
 * call back to, so the relay opens a websocket with the app-level token and Slack pushes events
 * down it. That is the whole reason Slack is reachable from this build at all.
 *
 * Two credentials, and they are not interchangeable:
 *
 * - **bot token** (`xoxb-…`) — `chat.postMessage`, and what `auth.test` identifies.
 * - **app-level token** (`xapp-…`, scope `connections:write`) — `apps.connections.open` only.
 *
 * An interface plus a factory, like `telegramClient`, so tests inject a transport and never touch
 * the network.
 */

import type { ChannelErrorCode } from '@lofiaistudio/shared';

/** What `auth.test` reports about the bot. */
export interface SlackIdentity {
  botName: string;
  teamName: string;
  teamId: string;
}

/** One message event, flattened. The raw payload is never stored. */
export interface SlackInboundMessage {
  /** Slack's `ts` — unique per channel, and what de-duplication keys on. */
  messageId: string;
  channelId: string;
  channelName: string;
  text: string;
  user?: string;
}

/** The websocket side, narrowed to what the relay uses. */
export interface SlackSocket {
  /** Register the frame handler. Returns an unsubscribe function. */
  onMessage(handler: (frame: unknown) => void): () => void;
  /** Register the close handler. */
  onClose(handler: (error?: Error) => void): () => void;
  /** Acknowledge one envelope, as Socket Mode requires within three seconds. */
  send(payload: Record<string, unknown>): Promise<void>;
  close(): void;
}

export interface SlackApi {
  authTest(signal?: AbortSignal): Promise<SlackIdentity>;
  /** `apps.connections.open` — needs the app-level token, not the bot token. */
  openSocketUrl(appToken: string, signal?: AbortSignal): Promise<string>;
  openSocket(url: string): Promise<SlackSocket>;
  postMessage(channelId: string, text: string, signal?: AbortSignal): Promise<{ ts: string }>;
  /** Conversations the bot can already see, newest activity first. */
  listConversations(signal?: AbortSignal): Promise<Array<{ id: string; name: string }>>;
}

/** A Slack failure with a stable code, so callers never string-match. */
export class SlackApiError extends Error {
  constructor(
    message: string,
    readonly code: ChannelErrorCode,
  ) {
    super(message);
    this.name = 'SlackApiError';
  }
}

/** Actionable advice for each failure code, shown under the message in the UI. */
export const SLACK_ERROR_HINTS: Record<ChannelErrorCode, string> = {
  'invalid-token':
    'Slack refused the token. A bot token starts with `xoxb-` and the app-level token with `xapp-` — check you pasted each one in the right field.',
  'already-polling':
    'Slack closed the socket because another client connected with this app. Socket Mode allows one connection per app unless two sockets are requested.',
  'rate-limited': 'Slack is rate-limiting this app. The relay backs off automatically.',
  'chat-not-found':
    'The app cannot see that conversation. Invite the bot to the channel, or send it a direct message first.',
  'webhook-conflict':
    'Socket Mode is off for this app. Turn it on in the Slack app settings and reinstall the app to the workspace.',
  unreachable: 'Could not reach slack.com. Check this machine’s internet connection or proxy settings.',
  timeout: 'Slack did not answer in time. This is usually a flaky connection — retrying is safe.',
  unknown: 'Slack returned an unexpected error. See the message above for the server’s own wording.',
};

/** Slack's `{ ok: false, error }` envelope, or a transport failure, as a coded error. */
function slackFailure(body: { error?: string }, status?: number): SlackApiError {
  const code = body.error ?? '';
  if (code === 'invalid_auth' || code === 'not_authed' || code === 'token_revoked' || status === 401) {
    return new SlackApiError(`Slack refused the token (${code || status})`, 'invalid-token');
  }
  if (code === 'missing_scope') {
    return new SlackApiError('The Slack app is missing a scope this call needs.', 'invalid-token');
  }
  if (code === 'channel_not_found' || code === 'not_in_channel') {
    return new SlackApiError(`Slack cannot see that conversation (${code})`, 'chat-not-found');
  }
  if (code === 'ratelimited' || status === 429) {
    return new SlackApiError('Slack is rate-limiting this app.', 'rate-limited');
  }
  return new SlackApiError(`Slack error: ${code || status || 'unknown'}`, 'unknown');
}

/** POST a Slack Web API method and unwrap `{ ok: true }`. */
async function post(
  baseUrl: string,
  method: string,
  token: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/${method}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new SlackApiError(
      `Could not reach Slack: ${error instanceof Error ? error.message : String(error)}`,
      'unreachable',
    );
  }

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.ok === true) return body;
  throw slackFailure(body as { error?: string }, response.status);
}

/**
 * A Socket Mode connection.
 *
 * `ws` is imported lazily: it is a dependency of the WebSocket server, and a relay test that never
 * opens a socket should not pay for the import (or need a fake for it).
 */
async function connectSocket(url: string): Promise<SlackSocket> {
  const { WebSocket } = await import('ws');
  const socket = new WebSocket(url);

  // Resolve only once the socket is OPEN: `ws` throws synchronously on `send` while CONNECTING,
  // and the first thing the relay does with a socket is acknowledge a frame.
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', (error: Error) => reject(error));
  });

  return {
    onMessage(handler) {
      const listener = (data: unknown) => {
        try {
          handler(JSON.parse(String(data)));
        } catch {
          // A frame we cannot parse is not worth failing the socket over.
        }
      };
      socket.on('message', listener);
      return () => socket.off('message', listener);
    },
    onClose(handler) {
      const listener = (code: number, reason: Buffer) =>
        handler(new Error(`Slack socket closed (${code}${reason?.length ? `: ${reason.toString()}` : ''})`));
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

export interface SlackClientOptions {
  /** Bot token. */
  token: string;
  /** Overridable so a test can point at a local fake. */
  baseUrl?: string;
}

/**
 * The real client.
 *
 * Note: plain `fetch`, *not* `safeFetch`. The SSRF guard exists to vet user-supplied skill URLs;
 * this base URL is a constant.
 */
export function createSlackClient(options: SlackClientOptions): SlackApi {
  const baseUrl = (options.baseUrl ?? 'https://slack.com/api').replace(/\/$/, '');
  const call = (method: string, token: string, payload: Record<string, unknown>, signal?: AbortSignal) =>
    post(baseUrl, method, token, payload, signal);

  return {
    async authTest(signal) {
      const body = await call('auth.test', options.token, {}, signal);
      return {
        botName: String(body.user ?? 'slack'),
        teamName: String(body.team ?? 'workspace'),
        teamId: String(body.team_id ?? ''),
      };
    },
    async openSocketUrl(appToken, signal) {
      const body = await call('apps.connections.open', appToken, {}, signal);
      const url = body.url;
      if (typeof url !== 'string' || !url) {
        throw new SlackApiError(
          'Slack did not return a socket URL. Is Socket Mode enabled for this app?',
          'webhook-conflict',
        );
      }
      return url;
    },
    openSocket(url) {
      return connectSocket(url);
    },
    async postMessage(channelId, text, signal) {
      const body = await call('chat.postMessage', options.token, { channel: channelId, text }, signal);
      return { ts: String(body.ts ?? '') };
    },
    async listConversations(signal) {
      const body = await call(
        'conversations.list',
        options.token,
        { types: 'im,public_channel,private_channel', limit: 20, exclude_archived: true },
        signal,
      );
      const channels = Array.isArray(body.channels) ? (body.channels as Array<Record<string, unknown>>) : [];
      return channels
        .map((entry) => ({ id: String(entry.id ?? ''), name: String(entry.name ?? entry.id ?? '') }))
        .filter((entry) => entry.id !== '');
    },
  };
}
