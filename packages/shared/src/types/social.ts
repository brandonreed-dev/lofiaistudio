// ============================================
// Social Types — the Socials panel
// ============================================

import type { SocialPlatform } from '../socialPlatforms.js';

/**
 * A connected social identity.
 *
 * **Not a `Channel`.** A channel (Telegram/Slack/Discord/Matrix) is a
 * bidirectional conversation with an agent, held open by a relay the server owns.
 * A social account is an outbound broadcast identity plus an inbound audience
 * response, reached by pull calls on a timer. Their secrets, their lifecycles and
 * their failure modes differ, so they are two records — see `docs/context/socials.md`.
 *
 * **Secrets.** `accessToken`, `refreshToken` and `appSecret` are AES-256-GCM at
 * rest and **masked on every read**; a blank value on save means "unchanged",
 * never "erase". `instanceUrl` is an address, not a credential, so it is stored in
 * the clear and read back to build requests.
 */
export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  /** Display label shown on the card — the create payload's required `name`. */
  name: string;
  /** The platform-side identity, e.g. `@lofi.bsky.social`. */
  handle: string;
  /** A stored on/off flag, which is what makes the card's switch real. */
  enabled: boolean;
  status: SocialAccountStatus;
  /** PDS / instance address. Only meaningful for a self-hosted account. */
  instanceUrl?: string;
  /** The platform's own account id (an AT Protocol DID, a Reddit username). */
  externalId?: string;
  /**
   * Where this account publishes, when the platform needs a destination.
   *
   * Reddit only: a submission goes to `r/name`, or to `u/yourname` for a profile post. Stored
   * rather than guessed, because posting into a community nobody chose is not a recoverable
   * mistake. Absent for Bluesky, which publishes to the account itself.
   */
  target?: string;
  /** Bearer token for the platform API. Encrypted at rest, masked on read. */
  accessToken?: string;
  /** When the platform issues one (Reddit does); encrypted and masked like the above. */
  refreshToken?: string;
  /** Bluesky's app password: a long-lived credential, encrypted and masked. */
  appSecret?: string;
  /**
   * Reddit's OAuth *app* id.
   *
   * Not a secret — it identifies the script app, not the account — so it is stored in the clear,
   * like `instanceUrl`. It has to be kept because Reddit's access token lasts an hour and the
   * refresh call is authenticated with the app id and secret.
   */
  clientId?: string;
  /** Absent means "not reported", never `0` — Reddit reports karma, not followers. */
  followersCount?: number;
  followersReportedAt?: string;
  lastSyncAt?: string;
  /** Why the last call failed, verbatim from the platform where possible. */
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

/** The four connectivity states the card renders. */
export const SOCIAL_ACCOUNT_STATUSES = ['connected', 'needs_reauth', 'error', 'unchecked'] as const;

export type SocialAccountStatus = (typeof SOCIAL_ACCOUNT_STATUSES)[number];

/** Result of `POST /api/social/accounts/test` — verified before anything is stored. */
export interface SocialAccountTestResult {
  success: boolean;
  /** The identity the platform resolved, e.g. `@lofi.bsky.social`. */
  identity?: string;
  followersCount?: number;
  error?: string;
  /** Actionable advice shown under the message. */
  hint?: string;
}

/** What one account contributes to a sync pass. */
export interface SocialSyncResult {
  accountId: string;
  ok: boolean;
  newInbound: number;
  followersCount?: number;
  error?: string;
}

export const SOCIAL_POST_STATUSES = ['draft', 'scheduled', 'publishing', 'published', 'partial', 'failed'] as const;

export type SocialPostStatus = (typeof SOCIAL_POST_STATUSES)[number];

/** Engagement as the platform reports it. Every field is a real count. */
export interface SocialPostEngagement {
  likes: number;
  replies: number;
  reposts: number;
}

/**
 * One target's outcome.
 *
 * A fan-out to several networks genuinely produces mixed results, so a per-target
 * record is what lets the post read `partial` rather than claiming a clean success
 * or a total failure.
 */
export interface SocialPublishOutcome {
  accountId: string;
  status: 'published' | 'failed';
  externalUrl?: string;
  /**
   * The platform's own id for what was created (an AT-URI, a Reddit fullname).
   *
   * Kept because the URL is for humans and the id is for the API: engagement is re-read by id, and
   * parsing an AT-URI back out of a `bsky.app` link would be guesswork.
   */
  externalId?: string;
  engagement?: SocialPostEngagement;
  at: string;
  error?: string;
}

/**
 * A post: the copy, the accounts it targets, and what happened.
 *
 * The title is stored as `name` because the record rides the generic CRUD surface
 * (`createCrudRoutes` requires `name` on the collections the UI always names) — the
 * `CalendarEvent` and `Task` precedent. The composer labels it "Title".
 */
export interface SocialPost {
  id: string;
  name: string;
  body: string;
  targetAccountIds: string[];
  status: SocialPostStatus;
  /** ISO instant the queue will publish at. Absent on a draft. */
  scheduledAt?: string;
  publishedAt?: string;
  /** One entry per attempted target, newest attempt last. */
  results: SocialPublishOutcome[];
  /** Set when this post answers an inbound item. */
  inReplyToInboundId?: string;
  origin: 'composer' | 'reply';
  createdAt: string;
  updatedAt: string;
}

export const SOCIAL_INBOUND_KINDS = ['comment', 'reply', 'dm', 'mention'] as const;

export type SocialInboundKind = (typeof SOCIAL_INBOUND_KINDS)[number];

/**
 * One inbound item — a comment, a reply, a mention or a direct message.
 *
 * De-duplicated on `(accountId, platformMessageId)`: a platform re-delivers an item
 * it did not see acknowledged, and a sync that ran twice must not double the feed.
 */
export interface SocialInboundItem {
  id: string;
  accountId: string;
  /** The platform's own id for the item — the dedupe key. */
  platformMessageId: string;
  kind: SocialInboundKind;
  author: string;
  authorHandle?: string;
  body: string;
  receivedAt: string;
  read: boolean;
  /** Set once a reply was published. */
  repliedAt?: string;
  externalUrl?: string;
}

/**
 * One audience snapshot, recorded by a sync pass.
 *
 * The growth chart plots these points as they are: nothing interpolates a gap, so a
 * week without a sync shows as a gap rather than a straight line that implies data.
 */
export interface SocialMetricsSnapshot {
  id: string;
  accountId: string;
  capturedAt: string;
  followers?: number;
  following?: number;
  posts?: number;
}

/**
 * The one read the sidebar badge, the KPI row and (later) the Dashboard share —
 * the `InboxSummary` arrangement, so the three cannot disagree.
 */
export interface SocialSummary {
  totalAccounts: number;
  /** Accounts whose last call succeeded. */
  connectedAccounts: number;
  /** Accounts the user has switched on. */
  enabledAccounts: number;
  /** Inbound items not yet read — the sidebar badge, and a real zero. */
  unreadInbound: number;
  /** Inbound items with no reply yet. */
  awaitingReply: number;
  /** Σ followers over the accounts that reported one. Never an estimate. */
  followers: number;
  /** How many accounts that sum covers — the figure's coverage caption. */
  followersReportedBy: number;
  /** Posts waiting in the queue. */
  scheduledPosts: number;
  /** When the soonest queued post fires; absent when the queue is empty. */
  nextScheduledAt?: string;
}

/** Inbound items are pruned at 90 days, matching the agent- and skill-run rule. */
export const SOCIAL_INBOX_RETENTION_DAYS = 90;

/** Audience snapshots are pruned at 180 days, matching `usageEvents`. */
export const SOCIAL_METRICS_RETENTION_DAYS = 180;

/** The queue tick's interval, in milliseconds (60 s — the task scheduler's cadence). */
export const SOCIAL_QUEUE_TICK_MS = 60_000;
