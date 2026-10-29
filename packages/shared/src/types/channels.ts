/**
 * Chat-channel types.
 *
 * A "channel" lets you and your agents talk where your team already is. The
 * **server** owns the connection — one long-polling relay per channel — so the
 * bot token never reaches the browser: it is encrypted at rest and reads return
 * a masked value only.
 */

/** Platforms a channel can target. */
export const CHANNEL_PLATFORMS = ['telegram', 'slack', 'teams', 'discord', 'whatsapp', 'matrix'] as const;

export type ChannelPlatform = (typeof CHANNEL_PLATFORMS)[number];

/**
 * Platforms with a working relay. The rest are selectable but honestly report
 * that their relay has not shipped yet.
 */
export const IMPLEMENTED_CHANNEL_PLATFORMS: readonly ChannelPlatform[] = ['telegram', 'slack', 'discord', 'matrix'];

/** How an agent responds on a channel. */
export type ChannelBehavior = 'respond' | 'approval' | 'readonly';

/** Live relay phase for a channel (`GET /api/channels/status`). */
export type ChannelRelayPhase = 'connecting' | 'polling' | 'retrying' | 'stopped';

export interface ChannelRelayStatus {
  channelId: string;
  phase: ChannelRelayPhase;
  attempts: number;
  lastError?: string;
  lastMessageAt?: string;
  nextRetryAt?: string;
  /** When the current poll loop started. */
  pollingSince?: string;
}

/**
 * A channel as the API returns it: the stored row (token masked) plus the live
 * relay phase and the size of its approval queue, so one read is enough to
 * render the tab.
 */
export interface ChannelWithStatus extends Channel {
  relay: ChannelRelayStatus;
  pendingApprovals: number;
}

export interface Channel {
  id: string;
  platform: ChannelPlatform;
  /** Display label, e.g. `Brandon DM`. */
  name: string;
  /** Resolved from the platform, e.g. `@my_bot`. */
  workspace: string;
  /** Agent ids allowed to speak on the channel. */
  agentIds: string[];
  behavior: ChannelBehavior;
  enabled: boolean;
  /**
   * Bot token, **encrypted at rest**. Reads return a masked value
   * (`123456789:AAH...xyz`) and never the plaintext.
   *
   * Telegram's bot token, Slack's `xoxb-` bot token, Discord's bot token, Matrix's access token.
   */
  botToken?: string;
  /**
   * Slack's **app-level** token (`xapp-…`), which is a second, separate secret.
   *
   * Socket Mode needs it to open the websocket (`apps.connections.open`) while replies go out on
   * the bot token, so Slack is the one platform with two credentials. Encrypted and masked exactly
   * like `botToken`.
   */
  appToken?: string;
  /**
   * Matrix's homeserver, e.g. `https://matrix.org`.
   *
   * Not a secret — it is the address the app talks to — so it is stored in the clear and read to
   * build every request. Only Matrix needs one: the other platforms' endpoints are constants.
   */
  homeserverUrl?: string;
  /** Chat the relay answers in, discovered from the platform. */
  chatId?: string;
  chatTitle?: string;
  /** Highest update id already handled — the resume watermark for polling. */
  lastUpdateId?: number;
  /**
   * Matrix's `/sync` cursor (`next_batch`) — the resume watermark for that transport.
   *
   * Kept apart from `lastUpdateId` because the two are different things: Telegram numbers every
   * update, while Matrix hands back an opaque token per *batch*.
   */
  lastSyncToken?: string;
  /** Why the relay last failed, so the row can say so out loud. */
  lastError?: string;
  lastMessageAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** One line of a channel transcript. Also the agent's rolling memory. */
export interface ChannelMessage {
  id: string;
  channelId: string;
  /** Inbound traffic reads as `user`, our replies as `assistant`. */
  role: 'user' | 'assistant';
  /** `in` = arrived from the platform, `out` = sent by us. */
  direction: 'in' | 'out';
  content: string;
  /** Platform-side message id, when the platform returns one. */
  platformMessageId?: string;
  timestamp: string;
}

/** A drafted reply held for approval (`behavior: 'approval'`). */
export interface ChannelApproval {
  id: string;
  channelId: string;
  chatId: string;
  /** The message that triggered the draft. */
  inboundText: string;
  /** What the agent wants to send; editable before approval. */
  draftReply: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  resolvedAt?: string;
}

/** Stable failure codes the channel test reports. */
export type ChannelErrorCode =
  | 'invalid-token'
  | 'already-polling'
  | 'rate-limited'
  | 'chat-not-found'
  | 'webhook-conflict'
  | 'unreachable'
  | 'timeout'
  | 'unknown';

/** Result of `POST /api/channels/:id/test`. */
export interface ChannelTestResult {
  success: boolean;
  /** Resolved bot identity, e.g. `@my_bot`. */
  identity?: string;
  chatId?: string;
  chatTitle?: string;
  code?: ChannelErrorCode;
  error?: string;
  /** Actionable advice for the code, shown under the message. */
  hint?: string;
}
