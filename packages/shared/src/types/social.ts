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
  /**
   * The project this account broadcasts for.
   *
   * The scope filter narrows accounts, posts and the inbound feed by it; a post copies its account's
   * project when it is saved, and a reply copies the item's account's.
   */
  projectId?: string;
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
  /**
   * The second half of an OAuth 1.0a token pair (X).
   *
   * OAuth 1.0a signs every request with *both* halves, so a token without its secret is unusable —
   * which is why this is its own field rather than being folded into `accessToken`. Encrypted and
   * masked exactly like the others.
   */
  tokenSecret?: string;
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

/** A reference to a post on the platform: the address a threaded reply has to name. */
export interface SocialPostRef {
  /** The post's at-uri. */
  uri: string;
  /** Its content hash — required by AT Protocol and absent from the notification's own payload. */
  cid: string;
}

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
  /**
   * The thread this item sits in, when the platform reported it.
   *
   * AT Protocol needs **both** ends to post a reply (`root` = the thread, `parent` = the post being
   * answered), and it needs ids *and* content hashes. Bluesky's notification carries them inside the
   * record, so they are stored here at sync time; an item without them can still be answered as a
   * mention, which is honest but not a thread.
   */
  replyTo?: { root: SocialPostRef; parent: SocialPostRef };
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

// ============================================
// Analytics
// ============================================

/**
 * The analytics window, in days.
 *
 * Three, not a free-text range: every point in the chart is a **recorded snapshot**, and snapshots
 * arrive on the sync interval. A window with one point in it has no growth to plot, so the seven-day
 * window would usually be empty — the three offered here are the three the data can support.
 */
export const SOCIAL_ANALYTICS_WINDOWS = [30, 90, 180] as const;

export type SocialAnalyticsWindow = (typeof SOCIAL_ANALYTICS_WINDOWS)[number];

/** One recorded audience figure. The chart plots these and interpolates nothing. */
export interface SocialFollowerPoint {
  at: string;
  followers: number;
}

/** One account's audience history, and its change across the window when there is enough to know it. */
export interface SocialFollowerSeries {
  accountId: string;
  platform: SocialPlatform;
  name: string;
  points: SocialFollowerPoint[];
  /** `last − first` over the window. **Absent with fewer than two points** — one point is not a trend. */
  change?: number;
}

/** One published post's engagement, summed across the targets that reported it. */
export interface SocialEngagementRow {
  postId: string;
  name: string;
  publishedAt?: string;
  likes: number;
  replies: number;
  reposts: number;
  /** `likes + replies + reposts`. Raw counts only — see `limits`. */
  total: number;
  /** How many targets contributed a count, so the row can state its own coverage. */
  reportingAccounts: number;
}

/** A weekday × hour cell of inbound volume, in this machine's local time. */
export interface SocialInboundHeatmapCell {
  /** 0 = Sunday, matching `Date.getDay()`. */
  weekday: number;
  /** 0–23, local. */
  hour: number;
  count: number;
}

/**
 * Everything the Analytics tab draws.
 *
 * **Every figure is a count of something recorded.** There is no impressions series, no engagement
 * *rate*, and no sentiment, because the two reachable APIs expose none of them — inventing a rate from
 * `likes / followers` would look like a measurement and mean nothing. `limits` carries that statement
 * to the panel rather than leaving it in this comment.
 */
export interface SocialAnalytics {
  windowDays: number;
  generatedAt: string;
  followers: {
    series: SocialFollowerSeries[];
    /** Σ of each account's most recent snapshot in the window. */
    current: number;
    /** Σ of `change` over the accounts that have one. Only comparable accounts contribute. */
    netChange: number;
    /** How many accounts had ≥2 snapshots — the net change's coverage. */
    accountsWithHistory: number;
    /** Accounts that reported a follower count at all. */
    reportingAccounts: number;
  };
  engagement: {
    rows: SocialEngagementRow[];
    likes: number;
    replies: number;
    reposts: number;
    total: number;
  };
  publishing: {
    /** Only days with at least one published post — a sparse series, not zero-filled. */
    byDay: { date: string; posts: number }[];
    published: number;
    scheduled: number;
    drafts: number;
  };
  inbound: {
    total: number;
    unread: number;
    byKind: Record<string, number>;
    /** 7 × 24 cells, local time. Empty cells are omitted. */
    heatmap: SocialInboundHeatmapCell[];
    /** The busiest cell, when there is one. */
    peak?: SocialInboundHeatmapCell;
  };
  /** What these figures are not, in sentences the panel prints verbatim. */
  limits: string[];
}
