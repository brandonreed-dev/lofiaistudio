/**
 * EmailSyncService.ts
 *
 * IMAP-based email synchronization service.
 * Connects to IMAP servers, fetches messages, and normalizes them
 * into the LocalAI Studio inbox message format.
 */

import { simpleParser } from 'mailparser';
import { v4 as uuidv4 } from 'uuid';
import { defined, isEmailProvider } from '@lofiaistudio/shared';
import type {
  EmailAccountConfig,
  EmailConnectionTestResult,
  EmailImapDiagnostics,
  InboxMessage,
} from '@lofiaistudio/shared';
import type { AdapterRegistry } from '../../adapters/index.js';
import { emailSendService } from './EmailSendService.js';
import { emailOAuthService, inspectAccessToken, validateMailToken } from './emailOAuth.js';
import { DEFAULT_IMAP_SSL_PORT, hasOAuthToken, normalizeEmailError, validateEmailAccountConfig } from './emailAuth.js';
import {
  IMAP_SYNC_TIMEOUT_MS,
  IMAP_TEST_TIMEOUT_MS,
  buildImapClientOptions,
  createImapSession,
  describeCapabilities,
  describeImapFailure,
} from './imapClient.js';
import type { ImapAccountFields, ImapFetchedMessage } from './imapClient.js';
import { DEFAULT_INBOX_LIMIT, mapImapFolder, planSyncFolders } from './imapFolders.js';
import { inboxAccountRepository, inboxMessageRepository } from '../repositories/index.js';
import { createLogger } from '../../services/logger.js';

const log = createLogger('email-sync');

// ── Types ──

interface SyncResult {
  added: number;
  updated: number;
  errors: string[];
  lastSyncAt: string;
  /** Mailboxes actually read during this pass, in the order they were read. */
  folders?: string[];
  /** Non-secret diagnostics for the last IMAP attempt. */
  diagnostics?: EmailImapDiagnostics;
  /** Set when the attempt failed on credentials, so the caller can retry once. */
  authFailure?: boolean;
  /** 1 for a normal attempt, 2 when a token refresh + retry was needed. */
  attempts?: number;
}

interface RawEmailMessage {
  uid: string;
  /** Mailbox this message was fetched from (UIDs are only unique per mailbox). */
  folderPath: string;
  messageId: string;
  from: string;
  to: string;
  cc?: string;
  subject: string;
  date: string;
  body: string;
  bodyHtml?: string;
  text: string;
  flags: string[];
  threadId?: string;
  attachments: Array<{
    filename: string;
    size: number;
    mimeType: string;
    contentId?: string;
    inline: boolean;
  }>;
  inReplyTo?: string;
  references: string[];
}

// ── Failure reporting ──

/** Message of an unknown thrown value, for log/`errors[]` lines. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ── Service ──

export class EmailSyncService {
  private syncTimers: Map<string, NodeJS.Timeout> = new Map();
  private adapterRegistry: AdapterRegistry | null = null;
  private defaultModelId: string | null = null;
  /**
   * Stamp identifying the sync pass in flight. Every message fetched during a
   * pass records it as `lastSeenAt`, which is how a second mailbox is told
   * apart from a folder move (see `processFetchedMessages`).
   */
  private passStartedAt = '';

  /** Set the AI adapter registry for AI-powered sync enhancements (classification, tagging). */
  setAdapterRegistry(registry: AdapterRegistry, defaultModelId?: string): void {
    this.adapterRegistry = registry;
    this.defaultModelId = defaultModelId ?? null;
  }

  getEmailAccounts(): EmailAccountConfig[] {
    const accounts = inboxAccountRepository.list();
    return accounts.filter((a) => isEmailProvider(a.provider));
  }

  getEmailAccount(accountId: string): EmailAccountConfig | null {
    const accounts = this.getEmailAccounts();
    return accounts.find((a: EmailAccountConfig) => a.id === accountId) ?? null;
  }

  saveEmailAccount(config: EmailAccountConfig): void {
    const accounts = inboxAccountRepository.list();
    const existingIdx = accounts.findIndex((a) => a.id === config.id);
    if (existingIdx >= 0) {
      accounts[existingIdx] = config;
    } else {
      accounts.push(config);
    }
    inboxAccountRepository.replace(accounts);
  }

  async testConnection(config: Partial<EmailAccountConfig>): Promise<EmailConnectionTestResult> {
    const warnings = validateEmailAccountConfig(config);

    // A Graph-audience token (or one missing the IMAP scope) can never work, so
    // report that before burning a connection attempt on it.
    if (config.oauthAccessToken && config.oauthProvider) {
      const validation = validateMailToken(config.oauthAccessToken, config.oauthProvider);
      if (!validation.ok) {
        return {
          success: false,
          imap: {
            success: false,
            ...defined('error', validation.error),
            diagnostics: this.describeImapAttempt(config),
          },
          smtp: null,
          ...defined('hint', validation.error),
          ...defined('warnings', warnings.length > 0 ? warnings : undefined),
        };
      }
    }

    const imap = await this.testImapConnection(config);
    // SMTP is only checked when configured, so IMAP-only accounts still verify.
    const smtp = config.smtpHost ? await emailSendService.verifySmtpConnection(config) : null;

    const success = imap.success && (smtp?.success ?? true);
    // Diagnose both legs independently: an SMTP AUTH policy is an admin setting
    // that would otherwise be hidden behind the IMAP message when both fail.
    const imapHint = imap.success ? undefined : normalizeEmailError(imap.error, config.provider);
    const smtpHint = smtp && !smtp.success ? normalizeEmailError(smtp.error, config.provider) : undefined;

    return {
      success,
      imap,
      smtp,
      ...defined('hint', success ? undefined : (imapHint?.message ?? smtpHint?.message)),
      ...defined('smtpHint', success ? undefined : smtpHint?.message),
      ...defined('warnings', warnings.length > 0 ? warnings : undefined),
    };
  }

  /** Connect, list the mailbox hierarchy and disconnect. */
  private async testImapConnection(
    config: Partial<ImapAccountFields>,
  ): Promise<{ success: boolean; error?: string; folders?: string[]; diagnostics: EmailImapDiagnostics }> {
    const session = createImapSession(config, { timeoutMs: IMAP_TEST_TIMEOUT_MS });

    try {
      await session.connect();
      const folders = await session.list();
      return {
        success: true,
        folders: folders.map((mailbox) => mailbox.path),
        diagnostics: this.describeImapAttempt(config, session.capabilities()),
      };
    } catch (error) {
      const message = describeImapFailure(error);
      return {
        success: false,
        error: message,
        // The capability list is most useful precisely when authentication (or
        // the mailbox itself) was refused.
        diagnostics: { ...this.describeImapAttempt(config, session.capabilities()), rawError: message },
      };
    } finally {
      await session.close();
    }
  }

  /** Everything we can report about an attempt without touching the token itself. */
  private describeImapAttempt(config: Partial<ImapAccountFields>, capabilities?: string[]): EmailImapDiagnostics {
    // Derived from the same options the client actually connects with, so the
    // diagnostics can never disagree with the attempt.
    const options = buildImapClientOptions(config);
    const usesOAuth = hasOAuthToken(config);

    return {
      host: options.host ?? '',
      port: options.port ?? DEFAULT_IMAP_SSL_PORT,
      tls: options.secure === true,
      starttls: options.doSTARTTLS === true && options.secure !== true,
      authMechanism: usesOAuth ? 'XOAUTH2' : 'LOGIN',
      ...defined('token', usesOAuth ? inspectAccessToken(config.oauthAccessToken as string) : undefined),
      ...describeCapabilities(capabilities),
    };
  }

  /**
   * Sync one account.
   *
   * With no `folder` every mailbox worth having is pulled — the inbox first,
   * then Sent/Drafts/Archive/Trash under whatever names this server uses — so
   * the panel's folder tabs have something to show. Passing a `folder` syncs
   * just that mailbox (the explicit "sync this one" path used by tests).
   */
  async syncAccount(accountId: string, folder?: string, limit?: number): Promise<SyncResult> {
    const found = this.getEmailAccount(accountId);
    if (!found) {
      return { added: 0, updated: 0, errors: ['Account not found'], lastSyncAt: new Date().toISOString() };
    }

    // Modern Auth tokens expire; refresh before touching the socket so a sync
    // never fails on a stale bearer token.
    const { account, refreshed } = await emailOAuthService.ensureFreshToken(found);
    if (refreshed) this.saveEmailAccount(account);
    if (account.lastError && account.status === 'needs_auth') {
      return { added: 0, updated: 0, errors: [account.lastError], lastSyncAt: new Date().toISOString() };
    }

    const first = await this.runImapSync(accountId, account, folder, limit);

    // An auth refusal is often just a stale or rotated token: refresh once and
    // retry before reporting a failure the user cannot act on.
    if (first.authFailure && account.authMethod === 'oauth2' && account.oauthRefreshToken) {
      // Force a refresh by presenting the account with no cached token: the two
      // keys are dropped rather than set to `undefined`, which
      // `exactOptionalPropertyTypes` distinguishes.
      const stale: EmailAccountConfig = { ...account };
      delete stale.oauthAccessToken;
      delete stale.oauthTokenExpiry;
      const forced = await emailOAuthService.ensureFreshToken(stale);
      if (forced.refreshed) {
        this.saveEmailAccount(forced.account);
        const retry = await this.runImapSync(accountId, forced.account, folder, limit);
        return { ...retry, attempts: 2 };
      }
      if (forced.account.lastError) {
        return { ...first, errors: [forced.account.lastError, ...first.errors] };
      }
    }

    return { ...first, attempts: 1 };
  }

  /**
   * A single IMAP pass: connect, then walk the mailboxes worth having and
   * normalise the newest messages of each. Never retries (the caller does).
   *
   * Two failure levels are on purpose:
   * - connect/list/auth problems are fatal (they are reported with diagnostics
   *   and can trigger the refresh-and-retry),
   * - one unreadable mailbox (renamed mid-flight, locked, missing) only adds a
   *   line to `errors[]`, because losing the inbox because "Archive" misbehaved
   *   would be worse than not syncing Archive.
   *
   * Note the fetch loop only does local work (parsing) — imapflow deadlocks if
   * another IMAP command is issued while `fetch()` is still streaming.
   */
  private async runImapSync(
    accountId: string,
    account: EmailAccountConfig,
    folder?: string,
    limit?: number,
  ): Promise<SyncResult> {
    const errors: string[] = [];
    const session = createImapSession(account, { timeoutMs: IMAP_SYNC_TIMEOUT_MS });
    let lock: { release(): void } | undefined;

    try {
      await session.connect();
      // One stamp for the whole pass: every message it touches carries it, so a
      // later mailbox can tell "already seen in another folder" from "moved".
      this.passStartedAt = new Date().toISOString();

      const targets = folder
        ? [{ path: folder, folder: mapImapFolder(folder), limit: limit ?? DEFAULT_INBOX_LIMIT }]
        : planSyncFolders(await session.list(), { inbox: limit ?? DEFAULT_INBOX_LIMIT });

      let added = 0;
      let updated = 0;
      const syncedFolders: string[] = [];
      let inboxFailure: unknown;

      for (const target of targets) {
        try {
          lock = await session.getMailboxLock(target.path);
          const total = session.mailboxExists();
          if (total > 0) {
            const start = Math.max(1, total - target.limit + 1);
            const messages: RawEmailMessage[] = [];
            for await (const message of session.fetch(`${start}:*`, {
              uid: true,
              source: true,
              flags: true,
              internalDate: true,
            })) {
              try {
                messages.push(await this.toRawMessage(message, target.path));
              } catch (parseError) {
                errors.push(`Parse: ${errorMessage(parseError)}`);
              }
            }

            const result = this.processFetchedMessages(accountId, account.provider, target.path, messages);
            added += result.added;
            updated += result.updated;
          }
          syncedFolders.push(target.path);
        } catch (error) {
          if (target.folder === 'inbox') inboxFailure = error;
          errors.push(`${target.path}: ${this.describeFolderFailure(error, account)}`);
        } finally {
          lock?.release();
          lock = undefined;
        }
      }

      if (inboxFailure) {
        // The one mailbox the user is looking at failed: report it the way a
        // failed sync has always been reported (status + diagnostics + retry).
        const raw = describeImapFailure(inboxFailure);
        const info = normalizeEmailError(raw, account.provider);
        this.updateAccountError(accountId, info.message);
        return {
          added,
          updated,
          errors,
          lastSyncAt: new Date().toISOString(),
          folders: syncedFolders,
          authFailure: info.code === 'invalid-credentials' || info.code === 'modern-auth-required',
          diagnostics: { ...this.describeImapAttempt(account, session.capabilities()), rawError: raw },
        };
      }

      this.updateLastSync(accountId);
      return { added, updated, errors, lastSyncAt: new Date().toISOString(), folders: syncedFolders };
    } catch (error) {
      const raw = describeImapFailure(error);
      const info = normalizeEmailError(raw, account.provider);
      errors.push(info.message);
      this.updateAccountError(accountId, info.message);
      return {
        added: 0,
        updated: 0,
        errors,
        lastSyncAt: new Date().toISOString(),
        // Only a credential refusal is worth a refresh+retry: a refused mailbox
        // or a retired basic-auth path is not fixed by a fresh token.
        authFailure: info.code === 'invalid-credentials' || info.code === 'modern-auth-required',
        diagnostics: { ...this.describeImapAttempt(account, session.capabilities()), rawError: raw },
      };
    } finally {
      lock?.release();
      await session.close();
    }
  }

  /** One mailbox failing to be read is a warning, not a failed sync. */
  private describeFolderFailure(error: unknown, account: EmailAccountConfig): string {
    const info = normalizeEmailError(describeImapFailure(error), account.provider);
    return info.message;
  }

  /** Parse one fetched message into the shape the rest of the service expects. */
  private async toRawMessage(message: ImapFetchedMessage, folderPath: string): Promise<RawEmailMessage> {
    const parsed = await simpleParser(message.source ?? Buffer.alloc(0));
    return {
      uid: String(message.uid),
      folderPath,
      messageId: parsed.messageId || uuidv4(),
      from: this.formatAddress(parsed.from),
      to: this.formatAddress(parsed.to),
      ...defined('cc', parsed.cc ? this.formatAddress(parsed.cc) : undefined),
      subject: parsed.subject || '(no subject)',
      date: (message.internalDate || parsed.date || new Date()).toISOString(),
      body: parsed.text || '',
      ...defined('bodyHtml', parsed.html || undefined),
      text: parsed.text || '',
      flags: [...(message.flags ?? [])],
      ...defined('threadId', parsed.inReplyTo || undefined),
      attachments: (parsed.attachments || []).map((att) => ({
        filename: att.filename || 'unnamed',
        size: att.size,
        mimeType: att.contentType,
        ...defined('contentId', att.contentId),
        inline: !!att.contentId,
      })),
      inReplyTo: Array.isArray(parsed.inReplyTo) ? parsed.inReplyTo[0] : parsed.inReplyTo || undefined,
      references: Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [],
    };
  }

  async syncAllAccounts(): Promise<Map<string, SyncResult>> {
    const accounts = this.getEmailAccounts().filter((a) => a.syncEnabled);
    const results = new Map<string, SyncResult>();
    for (const account of accounts) {
      const result = await this.syncAccount(account.id);
      results.set(account.id, result);
    }
    return results;
  }

  startPeriodicSync(accountId: string): void {
    const account = this.getEmailAccount(accountId);
    if (!account || !account.syncEnabled) return;
    this.stopPeriodicSync(accountId);
    const intervalMs = (account.syncIntervalMinutes || 5) * 60 * 1000;
    const timer = setInterval(() => {
      // A failed tick must not kill the interval, and it must not disappear either: the
      // account's own row carries the error to the panel, and this line is what an operator
      // reading the log will find.
      this.syncAccount(accountId).catch((error) => {
        log.warn(`scheduled sync failed for ${accountId}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, intervalMs);
    // The poll is a fallback, not a reason to keep the process alive.
    timer.unref?.();
    this.syncTimers.set(accountId, timer);
  }

  stopPeriodicSync(accountId: string): void {
    const timer = this.syncTimers.get(accountId);
    if (timer) {
      clearInterval(timer);
      this.syncTimers.delete(accountId);
    }
  }

  stopAllPeriodicSync(): void {
    for (const [, timer] of this.syncTimers) {
      clearInterval(timer);
    }
    this.syncTimers.clear();
  }

  // ── Private Helpers ──

  private formatAddress(addr: unknown): string {
    if (!addr) return '';
    if (typeof addr === 'object' && addr !== null && 'text' in addr) return (addr as { text: string }).text;
    if (typeof addr === 'object' && addr !== null && 'value' in addr) {
      const val = (addr as { value: Array<{ name?: string; address?: string }> }).value;
      if (Array.isArray(val)) return val.map((v) => `${v.name ? v.name + ' ' : ''}<${v.address}>`).join(', ');
    }
    return String(addr);
  }

  /**
   * Store one mailbox's fetched messages.
   *
   * Messages are matched by Message-ID first and UID second: UIDs are only
   * unique inside a mailbox, so the same message in Sent *and* Inbox would
   * otherwise be stored twice.
   *
   * When a duplicate turns up under a different folder, the folder is only
   * adopted if this pass has not already seen the message where it currently
   * lives — that is what tells a message filed into Archive (gone from the
   * inbox, found in the archive) apart from one that legitimately lives in two
   * mailboxes (found in both during the same pass, e.g. a message you sent
   * yourself). Without that check, filing into Archive would leave a copy in
   * the inbox forever.
   */
  private processFetchedMessages(
    accountId: string,
    provider: InboxMessage['provider'],
    folderPath: string,
    messages: RawEmailMessage[],
  ): { added: number; updated: number } {
    const existingMessages = inboxMessageRepository.list();
    const folder = mapImapFolder(folderPath);
    const now = new Date().toISOString();
    let added = 0;
    let updated = 0;

    for (const raw of messages) {
      const existingIdx = existingMessages.findIndex((m) => m.accountId === accountId && this.isSameMessage(m, raw));
      const existing = existingMessages[existingIdx];
      const seenInThisPass = Boolean(existing?.lastSeenAt && existing.lastSeenAt === this.passStartedAt);
      const keepsFolder = seenInThisPass && existing?.providerFolder !== folderPath;

      const inboxMsg: InboxMessage = {
        id: existing?.id ?? uuidv4(),
        accountId,
        provider,
        folder: keepsFolder ? (existing as InboxMessage).folder : folder,
        from: raw.from,
        to: raw.to,
        ...defined('cc', raw.cc),
        subject: raw.subject,
        snippet: raw.text.slice(0, 200),
        body: raw.text,
        ...defined('bodyHtml', raw.bodyHtml),
        ...defined('threadId', raw.threadId),
        read: raw.flags.includes('\\Seen'),
        starred: raw.flags.includes('\\Flagged'),
        flagged: raw.flags.includes('\\Flagged'),
        answered: raw.flags.includes('\\Answered'),
        ...defined('attachments', raw.attachments.length > 0 ? raw.attachments : undefined),
        ...defined('providerMessageId', raw.messageId),
        ...defined('providerUid', raw.uid),
        ...defined('providerFolder', keepsFolder ? existing?.providerFolder : folderPath),
        lastSeenAt: this.passStartedAt,
        createdAt: existing?.createdAt ?? raw.date,
        updatedAt: now,
      };

      if (existingIdx >= 0) {
        existingMessages[existingIdx] = inboxMsg;
        updated++;
      } else {
        existingMessages.push(inboxMsg);
        added++;
      }
    }
    inboxMessageRepository.replace(existingMessages);

    // Fire-and-forget AI classification for newly added messages
    if (this.adapterRegistry && added > 0) {
      this.classifyNewMessages(accountId, messages).catch((e: unknown) => {
        log.warn({ err: e }, 'AI classification failed during sync:');
      });
    }

    return { added, updated };
  }

  /**
   * Do two records describe the same message?
   *
   * The Message-ID header is the real identity; `providerUid` is only unique
   * inside one mailbox, so it is the fallback for messages without one.
   */
  private isSameMessage(existing: InboxMessage, raw: RawEmailMessage): boolean {
    const sameMailbox = existing.providerUid === raw.uid && existing.providerFolder === raw.folderPath;
    if (existing.providerMessageId && raw.messageId) {
      return existing.providerMessageId === raw.messageId;
    }
    return sameMailbox;
  }

  /** Background classify newly synced messages with AI (tags, urgency, spam score). */
  private async classifyNewMessages(accountId: string, rawMessages: RawEmailMessage[]): Promise<void> {
    const { emailAIService } = await import('./EmailAIService.js');
    const messages = inboxMessageRepository.list();
    for (const raw of rawMessages) {
      const msg = messages.find((m) => m.providerUid === raw.uid && m.accountId === accountId);
      if (!msg || msg.aiTags) continue; // Skip already classified
      try {
        const classification = await emailAIService.classifyMessage(msg);
        // Update the cached message (classifyMessage also caches, but be safe)
        msg.aiTags = classification.tags;
        msg.aiUrgency = classification.urgency;
        msg.spamScore = classification.spamScore;
      } catch {
        // Non-critical; continue
      }
    }
    inboxMessageRepository.replace(messages);
  }

  private updateLastSync(accountId: string): void {
    const accounts = inboxAccountRepository.list();
    const account = accounts.find((a) => a.id === accountId);
    if (account) {
      account.lastSyncAt = new Date().toISOString();
      account.status = 'connected';
      delete account.lastError;
      inboxAccountRepository.replace(accounts);
    }
  }

  private updateAccountError(accountId: string, error: string): void {
    const accounts = inboxAccountRepository.list();
    const account = accounts.find((a) => a.id === accountId);
    if (account) {
      account.lastError = error;
      account.status = 'disconnected';
      inboxAccountRepository.replace(accounts);
    }
  }
}

export const emailSyncService = new EmailSyncService();
