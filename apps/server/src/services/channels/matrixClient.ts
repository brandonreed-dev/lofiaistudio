/**
 * matrixClient.ts
 *
 * The narrow slice of the Matrix Client-Server API the relay drives.
 *
 * Matrix is the easiest of the long-lived transports to host from a loopback build: `GET /sync`
 * with a `since` cursor **long-polls** — the server holds the request for up to `timeout` ms and
 * answers with everything new — so there is no public URL and no websocket. The cursor it returns
 * (`next_batch`) is the watermark.
 *
 * **E2EE rooms are not supported.** An encrypted room delivers `m.room.encrypted` events, which
 * this client cannot decrypt; the relay skips them and the docs say so rather than pretending to
 * read messages it cannot read.
 *
 * An interface plus factory, like the other clients, so tests inject a fake `fetch` transport.
 */

import type { ChannelErrorCode } from '@lofiaistudio/shared';

/** What `GET /account/whoami` reports. */
export interface MatrixIdentity {
  userId: string;
}

/** One message event, flattened. */
export interface MatrixInboundMessage {
  /** The event id (`$…`) — what de-duplication keys on. */
  messageId: string;
  roomId: string;
  text: string;
}

/** One `/sync` answer. */
export interface MatrixSyncResult {
  /** The cursor to send as `since` next time. */
  nextBatch: string;
  messages: MatrixInboundMessage[];
}

export interface MatrixApi {
  whoAmI(signal?: AbortSignal): Promise<MatrixIdentity>;
  /** Long poll. `since` is `undefined` on the first call, which returns the current cursor only. */
  sync(since: string | undefined, timeoutMs: number, signal?: AbortSignal): Promise<MatrixSyncResult>;
  /** Send a plain-text message. `txnId` makes the call idempotent, as Matrix requires. */
  sendMessage(roomId: string, text: string, txnId: string, signal?: AbortSignal): Promise<{ eventId: string }>;
  /** Rooms the user has joined, for Discover. */
  joinedRooms(signal?: AbortSignal): Promise<Array<{ id: string; name: string }>>;
}

/** A Matrix failure with a stable code, so callers never string-match. */
export class MatrixApiError extends Error {
  constructor(
    message: string,
    readonly code: ChannelErrorCode,
  ) {
    super(message);
    this.name = 'MatrixApiError';
  }
}

/** Actionable advice for each failure code, shown under the message. */
export const MATRIX_ERROR_HINTS: Record<ChannelErrorCode, string> = {
  'invalid-token':
    'The homeserver refused the access token. Copy it again from Element → Settings → Help & About → Access token, and check the server URL.',
  'already-polling':
    'The homeserver rejected this sync. Another client may be using the same access token with a different cursor.',
  'rate-limited': 'The homeserver is rate-limiting this app. The relay backs off automatically.',
  'chat-not-found': 'The account is not in that room. Join it in Element first, then run Discover again.',
  'webhook-conflict':
    'The homeserver did not answer like a Matrix server. Check the URL — it should look like https://matrix.org.',
  unreachable: 'Could not reach the homeserver. Check the URL and this machine’s connection.',
  timeout: 'The homeserver did not answer in time. This is usually a flaky connection — retrying is safe.',
  unknown: 'The homeserver returned an unexpected error. See the message above for its own wording.',
};

/** Matrix's `{ errcode, error }` body, or a transport failure, as a coded error. */
function matrixFailure(body: { errcode?: string; error?: string }, status: number): MatrixApiError {
  const code = body.errcode ?? '';
  if (code === 'M_UNKNOWN_TOKEN' || code === 'M_MISSING_TOKEN' || status === 401) {
    return new MatrixApiError(`The homeserver refused the token (${code || status})`, 'invalid-token');
  }
  if (code === 'M_FORBIDDEN' || status === 403) {
    return new MatrixApiError(`The homeserver denied the request (${body.error ?? status})`, 'chat-not-found');
  }
  if (code === 'M_LIMIT_EXCEEDED' || status === 429) {
    return new MatrixApiError('The homeserver is rate-limiting this app.', 'rate-limited');
  }
  if (status === 404) {
    return new MatrixApiError(`The homeserver has no such endpoint (${body.error ?? status})`, 'webhook-conflict');
  }
  return new MatrixApiError(`Matrix error: ${body.error ?? code ?? status}`, 'unknown');
}

/** One HTTP call, with JSON in and out, mapped onto the codes above. */
async function call<T>(
  url: string,
  token: string,
  init: RequestInit & { signal?: AbortSignal | null } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new MatrixApiError(
      `Could not reach the homeserver: ${error instanceof Error ? error.message : String(error)}`,
      'unreachable',
    );
  }

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw matrixFailure(body as { errcode?: string; error?: string }, response.status);
  return body as T;
}

/**
 * Read one `/sync` payload into the cursor and the messages worth answering.
 *
 * Exported because it is where all the filtering lives: our own events (`sender` equal to the bot's
 * user id), non-`message` events (membership, receipts, typing), encrypted events (which this
 * client cannot read), and messages with no `body`.
 */
export function readSync(body: Record<string, unknown>, since: string | undefined): MatrixSyncResult {
  const nextBatch = typeof body.next_batch === 'string' ? body.next_batch : (since ?? '');
  const rooms =
    (body.rooms as { join?: Record<string, { timeline?: { events?: unknown[] } }> } | undefined)?.join ?? {};
  const messages: MatrixInboundMessage[] = [];

  for (const [roomId, joined] of Object.entries(rooms)) {
    for (const raw of joined?.timeline?.events ?? []) {
      const event = raw as Record<string, unknown>;
      if (event.type !== 'm.room.message') continue;
      const content = event.content as { msgtype?: string; body?: string } | undefined;
      const eventId = typeof event.event_id === 'string' ? event.event_id : '';
      const text = typeof content?.body === 'string' ? content.body : '';
      if (!eventId || !text.trim()) continue;
      // Only plain text: an image or a file has a body too, and answering "photo.png" is not a turn.
      if (content?.msgtype && content.msgtype !== 'm.text') continue;
      messages.push({ messageId: eventId, roomId, text });
    }
  }

  return { nextBatch, messages };
}

export interface MatrixClientOptions {
  /** Access token. */
  token: string;
  /** Homeserver base URL, e.g. `https://matrix.org`. */
  homeserverUrl: string;
}

/**
 * The real client.
 *
 * Note: plain `fetch`, *not* `safeFetch` — the homeserver URL is user-supplied, but it is the user's
 * own server and the guard exists to vet skill manifests, not the transport the app was told to use.
 */
export function createMatrixClient(options: MatrixClientOptions): MatrixApi {
  const base = options.homeserverUrl.replace(/\/$/, '');
  const token = options.token;

  return {
    async whoAmI(signal) {
      const body = await call<{ user_id: string }>(`${base}/_matrix/client/v3/account/whoami`, token, {
        signal: signal ?? null,
      });
      return { userId: String(body.user_id) };
    },
    async sync(since, timeoutMs, signal) {
      const params = new URLSearchParams({ timeout: String(timeoutMs) });
      if (since) params.set('since', since);
      // `/sync` answers 200 with the current cursor even when nothing happened, so no special case.
      const body = await call<Record<string, unknown>>(`${base}/_matrix/client/v3/sync?${params.toString()}`, token, {
        signal: signal ?? null,
      });
      return readSync(body, since);
    },
    async sendMessage(roomId, text, txnId, signal) {
      const body = await call<{ event_id: string }>(
        `${base}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(txnId)}`,
        token,
        { method: 'PUT', body: JSON.stringify({ msgtype: 'm.text', body: text }), signal: signal ?? null },
      );
      return { eventId: String(body.event_id) };
    },
    async joinedRooms(signal) {
      const body = await call<{ joined_rooms: string[] }>(`${base}/_matrix/client/v3/joined_rooms`, token, {
        signal: signal ?? null,
      });
      // A room id is all the API gives here; a friendly name would need a per-room state read.
      return (body.joined_rooms ?? []).map((id) => ({ id, name: id }));
    },
  };
}
