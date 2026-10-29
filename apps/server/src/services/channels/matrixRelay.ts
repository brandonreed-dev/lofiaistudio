/**
 * matrixRelay.ts
 *
 * Matrix's half of the channel relay: `GET /sync` long polling.
 *
 * The loop is the simplest of the four platforms, because Matrix already speaks the shape a relay
 * wants: `since` is a cursor the server hands back, and `/sync?timeout=30000` holds the request open
 * until something happens. So:
 *
 * 1. the first `/sync` carries no cursor and reads only the current `next_batch` — starting without
 *    it would replay the whole backlog;
 * 2. each later call sends that cursor and returns everything since;
 * 3. the cursor is saved **after** the batch is handled, so a crash mid-batch replays it and the
 *    inbound handler's de-duplication (on the event id) drops the repeats.
 *
 * **E2EE rooms are not supported**, and the docs say so: an encrypted room delivers
 * `m.room.encrypted`, which this client cannot decrypt, so those rooms stay silent rather than
 * producing garbled turns.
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
  MATRIX_ERROR_HINTS,
  MatrixApiError,
  createMatrixClient,
  type MatrixApi,
  type MatrixInboundMessage,
} from './matrixClient.js';

export interface MatrixRelayOptions extends RelayOptions {
  /** Overridable so tests never touch the network. */
  createClient?: (accessToken: string, homeserverUrl: string) => MatrixApi;
  /** Long-poll window. Matrix's own maximum, and what every client uses by default. */
  syncTimeoutMs?: number;
}

const DEFAULT_SYNC_TIMEOUT_MS = 30_000;

export class MatrixRelay extends BaseChannelRelay {
  readonly platform: ChannelPlatform = 'matrix';
  private readonly createClient: (accessToken: string, homeserverUrl: string) => MatrixApi;
  private readonly syncTimeoutMs: number;

  constructor(host: ChannelRelayHost, options: MatrixRelayOptions = {}) {
    super(host, options);
    this.createClient =
      options.createClient ??
      ((accessToken, homeserverUrl) => createMatrixClient({ token: accessToken, homeserverUrl }));
    this.syncTimeoutMs = options.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  }

  private clientFor(channel: Channel): MatrixApi {
    const homeserverUrl = channel.homeserverUrl?.trim() ?? '';
    if (!homeserverUrl) {
      throw new MatrixApiError('No homeserver URL saved for this channel.', 'webhook-conflict');
    }
    return this.createClient(this.host.resolveToken(channel), homeserverUrl);
  }

  protected override transportFor(channel: Channel): ChannelTransport {
    const client = this.clientFor(channel);
    let counter = 0;
    return {
      sendMessage: async (roomId, text, signal) => {
        // Matrix requires a transaction id per message; a counter plus the clock is enough to make
        // a retry idempotent without storing one.
        counter += 1;
        const { eventId } = await client.sendMessage(roomId, text, `lofi-${Date.now()}-${counter}`, signal);
        return { messageId: eventId };
      },
    };
  }

  protected override isAbort(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  /** A refused token or a URL that is not a homeserver needs a human. */
  protected override isFatal(error: unknown): boolean {
    return error instanceof MatrixApiError && (error.code === 'invalid-token' || error.code === 'webhook-conflict');
  }

  /** One connection: prime the cursor, then long-poll until the session is aborted. */
  protected override async runSession(session: RelaySession): Promise<void> {
    const { channel, signal } = session;
    const client = this.clientFor(channel);

    // A first sync with no cursor: it returns immediately with the current `next_batch`, so the
    // relay starts from "now" instead of replaying the room's history into the transcript.
    const stored = channel.lastSyncToken;
    let cursor = stored ?? (await client.sync(undefined, 0, signal)).nextBatch;
    if (!stored) this.host.saveChannel(channel.id, { lastSyncToken: cursor });
    session.healthy();

    while (!signal.aborted) {
      const batch = await client.sync(cursor, this.syncTimeoutMs, signal);
      if (signal.aborted) return;

      for (const message of batch.messages) {
        if (signal.aborted) return;
        await this.handleMessage(channel, client, message, session);
      }

      // Advance after handling: a crash mid-batch replays it, and the event-id de-duplication
      // drops the repeats.
      if (batch.nextBatch && batch.nextBatch !== cursor) {
        cursor = batch.nextBatch;
        this.host.saveChannel(channel.id, { lastSyncToken: cursor });
      }
      session.healthy();
    }
  }

  private async handleMessage(
    channel: Channel,
    client: MatrixApi,
    message: MatrixInboundMessage,
    session: RelaySession,
  ): Promise<void> {
    const current = this.host.getChannel(channel.id);
    if (!current) return;
    const inbound: InboundMessage = {
      messageId: message.messageId,
      chatId: message.roomId,
      chatTitle: message.roomId,
      text: message.text,
    };
    await this.host.handleInbound(current, inbound, this.transportFrom(client));
    session.handled();
  }

  /** The transport for an already-built client (the session's), rather than a fresh one. */
  private transportFrom(client: MatrixApi): ChannelTransport {
    let counter = 0;
    return {
      sendMessage: async (roomId, text, signal) => {
        counter += 1;
        const { eventId } = await client.sendMessage(roomId, text, `lofi-${Date.now()}-${counter}`, signal);
        return { messageId: eventId };
      },
    };
  }

  async test(token: string): Promise<ChannelTestResult> {
    if (!token.trim()) {
      return {
        success: false,
        code: 'invalid-token',
        error: 'Paste the access token first.',
        hint: MATRIX_ERROR_HINTS['invalid-token'],
      };
    }
    return {
      success: false,
      code: 'webhook-conflict',
      error: 'Matrix needs a homeserver URL as well as a token.',
      hint: 'Add the homeserver URL (e.g. https://matrix.org) to test this channel.',
    };
  }

  /**
   * Find a room to answer in: the first joined room.
   *
   * `joined_rooms` returns ids only, so the title is the id — a friendly name would cost one state
   * read per room, which is not worth a request on a Discover that the user runs once.
   */
  async discover(channel: Channel): Promise<ChannelTestResult> {
    let client: MatrixApi;
    try {
      client = this.clientFor(channel);
    } catch (error) {
      return failure(error);
    }

    try {
      const identity = await client.whoAmI();
      const rooms = await client.joinedRooms();
      const first = rooms[0];
      if (!first) {
        return {
          success: false,
          code: 'chat-not-found',
          error: 'The account has not joined any rooms.',
          hint: 'Join a room in Element, then run Discover again.',
        };
      }
      this.host.saveChannel(channel.id, { chatId: first.id, chatTitle: first.name, workspace: identity.userId });
      return { success: true, identity: identity.userId, chatId: first.id, chatTitle: first.name };
    } catch (error) {
      return failure(error);
    }
  }
}

/** A Matrix failure as the panel's test result. */
function failure(error: unknown): ChannelTestResult {
  if (error instanceof MatrixApiError) {
    return { success: false, code: error.code, error: error.message, hint: MATRIX_ERROR_HINTS[error.code] };
  }
  return {
    success: false,
    code: 'unknown',
    error: error instanceof Error ? error.message : String(error),
    hint: MATRIX_ERROR_HINTS.unknown,
  };
}
