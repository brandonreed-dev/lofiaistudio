// ============================================
// Inbox Types
// ============================================

export type InboxProvider =
  | 'email'
  | 'gmail'
  | 'apple-mail'
  | 'reddit'
  | 'x'
  | 'youtube'
  | 'slack'
  | 'discord'
  | 'telegram';

export type InboxFolder = 'inbox' | 'sent' | 'drafts' | 'starred' | 'archive' | 'trash';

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
  // IMAP settings
  imapHost: string;
  imapPort: number;
  imapSecurity: 'ssl' | 'starttls' | 'none';
  imapUsername: string;
  imapPassword?: string;
  // SMTP settings
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'ssl' | 'starttls' | 'none';
  smtpUsername: string;
  smtpPassword?: string;
  // OAuth
  oauthProvider?: 'google';
  oauthAccessToken?: string;
  oauthRefreshToken?: string;
  oauthTokenExpiry?: string;
  // Sync settings
  syncEnabled: boolean;
  syncIntervalMinutes: number;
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
  // AI features
  aiSummary?: string;
  aiTags?: string[];
  aiUrgency?: 'low' | 'medium' | 'high';
  spamScore?: number;
  // Timestamps
  createdAt: string;
  updatedAt: string;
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