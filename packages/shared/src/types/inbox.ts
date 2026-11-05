// ============================================
// Inbox Types
// ============================================

import type { EmailOAuthProviderId, InboxProvider } from '../emailProviders.js';

export type { InboxProvider, EmailOAuthProviderId, EmailSignInMethod, EmailSignInOption } from '../emailProviders.js';

export type InboxFolder = 'inbox' | 'sent' | 'drafts' | 'starred' | 'archive' | 'trash';

// ── Authentication ──

/**
 * How an email account authenticates against its provider.
 *
 * `app-password` is a legacy alias for a password the provider generated: the
 * UI and storage use `password` for both, because the servers treat them
 * identically (only `oauth2` changes the IMAP/SMTP handshake).
 */
export type EmailAuthMethod = 'password' | 'app-password' | 'oauth2';

/** Microsoft Entra authority segment; `common` covers work and personal accounts. */
export type EmailOAuthTenant = 'common' | 'organizations' | 'consumers';

/**
 * Which resource a device-code sign-in is for.
 *
 * AAD issues one token per resource, so the Exchange-scoped mail token can never
 * call Microsoft Graph. Calendar access is therefore a *separate* consent with
 * its own token, stored alongside the mail one.
 */
export type EmailOAuthPurpose = 'mail' | 'calendar';

/**
 * Device-code sign-in challenge. The browser only ever receives the user code
 * and a session id — access and refresh tokens stay on the server.
 */
export interface EmailOAuthDeviceCodeChallenge {
  /** Opaque id for the in-flight sign-in, used to poll and to attach tokens on save. */
  sessionId: string;
  provider: EmailOAuthProviderId;
  userCode: string;
  verificationUri: string;
  message: string;
  expiresAt: string;
  intervalSeconds: number;
}

export type EmailOAuthDeviceCodeStatus = 'pending' | 'slow_down' | 'complete' | 'expired' | 'denied' | 'error';

/**
 * Non-secret facts about the token an account holds, decoded server-side for
 * troubleshooting (a mailbox can be signed in yet still refuse IMAP if the
 * token's audience/scope belong to a different API).
 */
export interface EmailTokenDiagnostics {
  /** True when the token is a JWT we could read; opaque tokens are reported as-is. */
  decodable: boolean;
  /** Token audience, e.g. `https://outlook.office.com` (the mail resource) or `https://graph.microsoft.com`. */
  audience?: string;
  /** Granted scopes (`scp`) or app roles (`roles`). */
  scopes: string[];
  tenantId?: string;
  username?: string;
  expiresAt?: string;
}

export interface EmailOAuthDeviceCodePollResult {
  status: EmailOAuthDeviceCodeStatus;
  /** Present once the user finishes signing in. */
  account?: { email: string; expiresAt?: string };
  error?: string;
  /** Populated when the sign-in failed for a token-shaped reason. */
  diagnostics?: EmailTokenDiagnostics;
}

export interface InboxAccount {
  id: string;
  provider: InboxProvider;
  integrationId: string;
  label: string;
  email?: string;
  username?: string;
  channelId?: string;
  status: 'connected' | 'disconnected' | 'needs_auth';
  lastSyncAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Email account configuration for IMAP/SMTP providers.
 * Extends InboxAccount with connection details for email sync.
 */
export interface EmailAccountConfig {
  id: string;
  provider: InboxProvider;
  label: string;
  email: string;
  /**
   * The project this mailbox belongs to.
   *
   * Mail itself is external and cannot be attributed — the account is what a user can file, so the
   * Inbox panel's scope narrows the account rail and every message inherits its account's project.
   */
  projectId?: string;
  // IMAP settings
  imapHost: string;
  imapPort: number;
  imapSecurity: 'ssl' | 'starttls' | 'none';
  imapUsername: string;
  imapPassword?: string;
  /** Opt-in for self-hosted servers with self-signed certificates (defaults to strict validation). */
  allowInvalidCert?: boolean;
  // SMTP settings
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'ssl' | 'starttls' | 'none';
  smtpUsername: string;
  smtpPassword?: string;
  /** How the account authenticates. Defaults to `password` when omitted. */
  authMethod?: EmailAuthMethod;
  // OAuth2 (Modern Auth). Tokens are held server-side and never returned to the UI.
  oauthProvider?: EmailOAuthProviderId;
  oauthClientId?: string;
  oauthTenant?: EmailOAuthTenant;
  oauthScopes?: string[];
  /** Audience of the stored access token (e.g. `https://outlook.office.com`); decoded server-side. */
  oauthAudience?: string;
  oauthAccessToken?: string;
  oauthRefreshToken?: string;
  oauthTokenExpiry?: string;
  // ── Calendar sign-in (Microsoft Graph needs its own consent) ──────────
  /** Provider that granted calendar access; set only once that sign-in completes. */
  calendarOAuthProvider?: EmailOAuthProviderId;
  calendarOAuthClientId?: string;
  calendarOAuthTenant?: EmailOAuthTenant;
  calendarOAuthAccessToken?: string;
  calendarOAuthRefreshToken?: string;
  calendarOAuthTokenExpiry?: string;
  calendarOAuthAudience?: string;
  calendarOAuthScopes?: string[];
  // Sync settings
  syncEnabled: boolean;
  syncIntervalMinutes: number;
  /**
   * CalDAV base URL, when the provider publishes none (a self-hosted server).
   * Ignored for providers with a well-known endpoint, and unused by Microsoft.
   */
  calendarUrl?: string;
  // Status
  status: 'connected' | 'disconnected' | 'needs_auth';
  lastSyncAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InboxMessage {
  id: string;
  accountId: string;
  provider: InboxProvider;
  folder: InboxFolder;
  from: string;
  to?: string;
  cc?: string;
  subject?: string;
  snippet?: string;
  body?: string;
  bodyHtml?: string;
  threadId?: string;
  read: boolean;
  starred: boolean;
  flagged: boolean;
  answered: boolean;
  attachments?: Array<{
    filename: string;
    size: number;
    mimeType: string;
    contentId?: string;
    inline: boolean;
  }>;
  providerMessageId?: string;
  providerUid?: string;
  /** Mailbox the message was fetched from, so flag/move actions can address it exactly. */
  providerFolder?: string;
  /**
   * Last sync pass that saw this message in `providerFolder`. Used to tell a
   * message that lives in two mailboxes (Sent + Inbox) from one that has been
   * moved out of the folder it was last filed under.
   */
  lastSeenAt?: string;
  // AI features
  aiSummary?: string;
  aiTags?: string[];
  aiUrgency?: 'low' | 'medium' | 'high';
  spamScore?: number;
  // Timestamps
  createdAt: string;
  updatedAt: string;
}

/** Non-secret diagnostics for one IMAP attempt, surfaced to the account modal. */
export interface EmailImapDiagnostics {
  host: string;
  port: number;
  tls: boolean;
  starttls: boolean;
  /**
   * Mechanism this client will use for the account: `XOAUTH2` when a bearer
   * token is configured, otherwise a password mechanism. Derived from the
   * configuration — `authAttempted` records what the exchange actually reached.
   */
  authMechanism: 'XOAUTH2' | 'CRAM-MD5' | 'LOGIN' | 'none';
  /**
   * Capability list the server advertised, verbatim. This is what settles
   * "which authentication is even possible here" questions — e.g. a Microsoft
   * 365 mailbox answering `… AUTH=PLAIN AUTH=XOAUTH2 … LOGINDISABLED`.
   */
  capabilities?: string[];
  /** True when the server advertises `LOGINDISABLED` (plaintext `LOGIN` refused). */
  logindisabledAdvertised?: boolean;
  /** Whether the server advertised AUTH=XOAUTH2 in its capability list. */
  serverSupportsXoauth2?: boolean;
  /** Claims of the bearer token used, when the account is on OAuth2. */
  token?: EmailTokenDiagnostics;
  /** The server's own error text, verbatim, so nothing is lost in translation. */
  rawError?: string;
}

/** Result of one protocol leg of an account connection test. */
export interface EmailConnectionTestLeg {
  success: boolean;
  error?: string;
  diagnostics?: EmailImapDiagnostics;
}

/** Result of `POST /api/inbox/accounts/test` — one entry per checked protocol. */
export interface EmailConnectionTestResult {
  /** True only when every checked protocol succeeded. */
  success: boolean;
  imap: EmailConnectionTestLeg & { folders?: string[] };
  /** Null when no SMTP host was supplied, so IMAP-only accounts still verify. */
  smtp: EmailConnectionTestLeg | null;
  /** Actionable, provider-aware guidance when `success` is false. */
  hint?: string;
  /**
   * Guidance for the SMTP leg when it has its own diagnosis. Kept separately so
   * an SMTP AUTH policy (an admin setting) is never hidden behind the IMAP
   * message when both legs fail.
   */
  smtpHint?: string;
  /** Non-fatal configuration warnings (e.g. OAuth requested over an unencrypted socket). */
  warnings?: string[];
}

/**
 * Live-sync state of an account: one long-lived IMAP connection per mailbox
 * (IMAP IDLE) so new mail is fetched as it arrives, with the periodic poll as
 * the fallback whenever that connection cannot be held.
 */
export type EmailWatchPhase = 'connecting' | 'watching' | 'retrying' | 'stopped';

export interface EmailWatchStatus {
  accountId: string;
  phase: EmailWatchPhase;
  /** Consecutive failed connection attempts (reset once a watch is established). */
  attempts: number;
  /** Mailbox being watched, e.g. `INBOX`. */
  mailbox?: string;
  lastError?: string;
  /** When the current IDLE connection was established. */
  watchingSince?: string;
  /** When the last "new mail" notification arrived. */
  lastMailAt?: string;
  /** When the next reconnect attempt is due (phase `retrying`). */
  nextRetryAt?: string;
}

export interface InboxSummary {
  totalUnread: number;
  totalStarred: number;
  accounts: Array<{
    accountId: string;
    label: string;
    provider: InboxProvider;
    unread: number;
  }>;
}

// ── Email Threading ──

export interface EmailThreadTurn {
  level: number;
  bodyHtml: string;
  bodyText: string;
  meta: string | null; // "Alice <a@x> · May 5"
}

// ── AI Features ──

export interface EmailAISummary {
  messageId: string;
  bullets: string[];
  actionItems: string[];
  deadlines: string[];
  generatedAt: string;
}

export interface EmailClassification {
  spam: boolean;
  spamScore: number;
  urgency: 'low' | 'medium' | 'high';
  tags: string[];
}

export interface SmartReplyOption {
  id: string;
  text: string;
  tone: 'professional' | 'casual' | 'friendly' | 'concise';
}

export interface WritingStyle {
  accountId: string;
  vocabulary: string[];
  tone: 'formal' | 'casual' | 'neutral';
  commonPhrases: string[];
  avgSentenceLength: number;
  extractedAt: string;
}

// ── Compose ──

export interface ComposeEmailRequest {
  accountId: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  bodyHtml?: string;
  attachments?: Array<{
    filename: string;
    content: string; // base64
    mimeType: string;
  }>;
  replyToMessageId?: string;
  scheduleAt?: string; // ISO date for scheduled send
}

// ── Scheduled Emails ──

export interface ScheduledEmail {
  id: string;
  accountId: string;
  composeRequest: ComposeEmailRequest;
  scheduledAt: string;
  status: 'pending' | 'approved' | 'sent' | 'failed';
  createdAt: string;
  sentAt?: string;
  error?: string;
}

// ── Auto-Reply ──

export interface AutoReplyConfig {
  enabled: boolean;
  subject: string;
  message: string;
  startTime?: string; // ISO date
  endTime?: string; // ISO date
  scope: 'all' | 'account';
  accountId?: string;
  excludeAutomated: boolean;
  cooldownHours: number;
}
