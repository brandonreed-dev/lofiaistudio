import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { defined, oauthProviderForEmailProvider } from '@lofiaistudio/shared';
import type {
  EmailAccountConfig,
  EmailClassification,
  EmailOAuthProviderId,
  EmailOAuthTenant,
  InboxFolder,
  InboxMessage,
  SmartReplyOption,
  WritingStyle,
  EmailThreadTurn,
} from '@lofiaistudio/shared';
import {
  emailSyncService,
  emailSendService,
  emailAIService,
  emailAIOptionsFromBody,
  emailWatcher,
  restartAccountSync,
  stopAccountSync,
} from '../../services/email/index.js';
import { applyMessageFlags, fetchMessageAttachment, moveMessageToFolder } from '../../services/email/imapActions.js';
import type { ActionTarget, MailboxActionOutcome } from '../../services/email/imapActions.js';
import { EmailOAuthError, emailOAuthService } from '../../services/email/emailOAuth.js';
import { createApiRouteHelpers } from './context.js';
import { inboxAccountRepository, inboxMessageRepository } from '../../services/repositories/index.js';

/** Folders a message can be moved into — `starred` is a flag, not a mailbox. */
const MOVABLE_FOLDERS: InboxFolder[] = ['inbox', 'sent', 'drafts', 'archive', 'trash'];

/** A stored row: `updateInCollection` needs the id, the rest is open-ended. */

/** What a mailbox action reports back, including where a move landed. */
type MailboxOutcome = MailboxActionOutcome & { destinationPath?: string };

/**
 * Inbox & email-assistant routes.
 *
 * Mounted at `/inbox`, so the public paths are `/api/inbox/*` (accounts,
 * messages, compose, schedule, and the AI assistant endpoints). Email services
 * are imported directly; their internals are mocked in tests.
 */

/**
 * Normalize an account payload from the UI into a stored `EmailAccountConfig`.
 *
 * Keeps Modern Auth fields (they used to be dropped by the old inline whitelist,
 * which silently discarded OAuth tokens) and defaults password accounts to
 * `authMethod: 'password'`.
 *
 * The auth fields are also reconciled with provider policy: `oauth2` is only
 * kept for a provider that actually has an OAuth path, with the matching
 * `oauthProvider` filled in from that policy. A client can therefore never store
 * an `oauth2` account with no provider/token to refresh from (which is what used
 * to happen when the modal offered "Sign in with Microsoft" on Gmail or a plain
 * IMAP account).
 */
function normalizeAccountPayload(config: Record<string, unknown>): EmailAccountConfig {
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length > 0 ? value : undefined;
  const provider = (config.provider as EmailAccountConfig['provider']) || 'email';
  const supportedOAuthProvider = oauthProviderForEmailProvider(provider);
  const oauthAccessToken = text(config.oauthAccessToken);
  const requestedAuthMethod = config.authMethod as EmailAccountConfig['authMethod'] | undefined;
  const wantsOAuth =
    requestedAuthMethod === 'oauth2' || (requestedAuthMethod === undefined && Boolean(oauthAccessToken));
  const authMethod: EmailAccountConfig['authMethod'] = wantsOAuth && supportedOAuthProvider ? 'oauth2' : 'password';
  const usesOAuth = authMethod === 'oauth2';

  return {
    id: text(config.id) ?? uuidv4(),
    provider,
    label: (config.label as string) || 'Email Account',
    email: (config.email as string) || '',
    imapHost: (config.imapHost as string) || '',
    imapPort: (config.imapPort as number) || 993,
    imapSecurity: (config.imapSecurity as EmailAccountConfig['imapSecurity']) || 'ssl',
    imapUsername: (config.imapUsername as string) || (config.email as string) || '',
    ...defined('imapPassword', usesOAuth ? undefined : text(config.imapPassword)),
    allowInvalidCert: config.allowInvalidCert === true,
    smtpHost: (config.smtpHost as string) || '',
    smtpPort: (config.smtpPort as number) || 587,
    smtpSecurity: (config.smtpSecurity as EmailAccountConfig['smtpSecurity']) || 'starttls',
    smtpUsername: (config.smtpUsername as string) || (config.email as string) || '',
    ...defined('smtpPassword', usesOAuth ? undefined : text(config.smtpPassword)),
    authMethod,
    ...defined('oauthProvider', usesOAuth && supportedOAuthProvider ? supportedOAuthProvider : undefined),
    ...defined('oauthClientId', usesOAuth ? text(config.oauthClientId) : undefined),
    ...defined('oauthTenant', usesOAuth ? (config.oauthTenant as EmailAccountConfig['oauthTenant']) : undefined),
    ...defined(
      'oauthScopes',
      usesOAuth && Array.isArray(config.oauthScopes) ? (config.oauthScopes as string[]) : undefined,
    ),
    ...defined('oauthAccessToken', usesOAuth ? oauthAccessToken : undefined),
    ...defined('oauthRefreshToken', usesOAuth ? text(config.oauthRefreshToken) : undefined),
    ...defined('oauthTokenExpiry', usesOAuth ? text(config.oauthTokenExpiry) : undefined),
    syncEnabled: config.syncEnabled !== false,
    syncIntervalMinutes: (config.syncIntervalMinutes as number) || 5,
    // Set once, when the account is connected under a project scope. An edit passes it back unchanged
    // and `PUT /accounts/:id` pins it to the stored value, so this can never re-scope an account.
    ...defined('projectId', text(config.projectId)),
    status: 'disconnected' as const,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Final guard for an account about to be persisted (used after an OAuth session
 * has been applied, and on updates): an `oauth2` account for a provider with no
 * OAuth path is downgraded to a password account and its orphaned token fields
 * are dropped, so nothing unrefreshable is ever written.
 */
function reconcileAuthMethod(account: EmailAccountConfig): EmailAccountConfig {
  if (account.authMethod !== 'oauth2') return account;

  const supportedOAuthProvider = oauthProviderForEmailProvider(account.provider);
  if (!supportedOAuthProvider) {
    const downgraded: EmailAccountConfig = { ...account, authMethod: 'password' };
    // Drop the orphaned token fields entirely: `undefined` would leave the keys
    // present, which `exactOptionalPropertyTypes` treats as a different thing.
    delete downgraded.oauthProvider;
    delete downgraded.oauthScopes;
    delete downgraded.oauthAccessToken;
    delete downgraded.oauthRefreshToken;
    delete downgraded.oauthTokenExpiry;
    return downgraded;
  }

  // Trust the policy over the client for the provider id itself.
  return { ...account, oauthProvider: supportedOAuthProvider };
}

export function createInboxRouter(): Router {
  const router = Router();
  const { respond, fail, now } = createApiRouteHelpers(router);

  /**
   * Push a change to the mailbox a stored message came from.
   *
   * The local copy is updated first and always kept: a server that refuses the
   * change (no MOVE support, folder renamed, offline) must not cost the user
   * their click, so the outcome travels back with the message instead.
   */
  const pushToMailbox = async (
    message: InboxMessage,
    run: (account: EmailAccountConfig, target: ActionTarget) => Promise<MailboxOutcome>,
  ): Promise<MailboxOutcome> => {
    const account = emailSyncService.getEmailAccount(message.accountId);
    if (!account) return { applied: false, warning: 'The account for this message is no longer connected.' };
    return run(account, message as unknown as ActionTarget);
  };

  // List email accounts
  router.get('/accounts', async (_req, res) => {
    try {
      const accounts = inboxAccountRepository.list();
      respond(res, accounts);
    } catch (error) {
      fail(res, error);
    }
  });

  // List inbox messages (optionally filtered by account/folder)
  router.get('/messages', async (req, res) => {
    try {
      const accountId = req.query.accountId as string | undefined;
      const folder = req.query.folder as string | undefined;
      const starredOnly = req.query.starred === 'true';
      const unreadOnly = req.query.unread === 'true';
      const limit = Number(req.query.limit) || 0;

      let messages = inboxMessageRepository.list();
      if (accountId) messages = messages.filter((m) => m.accountId === accountId);
      // Starred is a *flag*, not a folder: most servers (Outlook included) have
      // no Starred mailbox, so the Starred tab asks for flagged mail wherever it
      // lives instead of for a folder that would always be empty.
      if (folder && folder !== 'starred') messages = messages.filter((m) => m.folder === folder);
      if (folder === 'starred' || starredOnly) messages = messages.filter((m) => m.starred === true);
      if (unreadOnly) messages = messages.filter((m) => m.read !== true);

      messages = messages.sort((a, b) => ((a.createdAt as string) > (b.createdAt as string) ? -1 : 1));
      if (limit > 0) messages = messages.slice(0, limit);
      respond(res, messages);
    } catch (error) {
      fail(res, error);
    }
  });

  // Mark a message read/unread (locally, and in the mailbox it came from)
  router.post('/messages/:id/read', async (req, res) => {
    try {
      const { read } = req.body as { read: boolean };
      const updated = inboxMessageRepository.update(req.params.id, {
        read,
        updatedAt: now(),
      });
      if (!updated) return fail(res, 'Message not found', 404);

      const mailbox = await pushToMailbox(updated, (account, target) =>
        applyMessageFlags(account, target, read ? { add: ['\\Seen'] } : { remove: ['\\Seen'] }),
      );
      respond(res, { ...updated, mailbox });
    } catch (error) {
      fail(res, error);
    }
  });

  // Star/unstar a message (IMAP `\Flagged`)
  router.post('/messages/:id/star', async (req, res) => {
    try {
      const { starred } = req.body as { starred: boolean };
      const updated = inboxMessageRepository.update(req.params.id, {
        starred,
        // `flagged` is the same IMAP flag under the old field name; keeping both
        // in step is what stops a star from reappearing after the next sync.
        flagged: starred,
        updatedAt: now(),
      });
      if (!updated) return fail(res, 'Message not found', 404);

      const mailbox = await pushToMailbox(updated, (account, target) =>
        applyMessageFlags(account, target, starred ? { add: ['\\Flagged'] } : { remove: ['\\Flagged'] }),
      );
      respond(res, { ...updated, mailbox });
    } catch (error) {
      fail(res, error);
    }
  });

  // Move a message to another folder
  router.post('/messages/:id/move', async (req, res) => {
    try {
      const { folder } = req.body as { folder: InboxFolder };
      if (!MOVABLE_FOLDERS.includes(folder)) {
        return fail(res, `Cannot move a message to "${folder}" — star it instead.`, 400);
      }
      const existing = inboxMessageRepository.list().find((m) => m.id === req.params.id);
      if (!existing) return fail(res, 'Message not found', 404);

      const outcome = await pushToMailbox(existing, (account, target) => moveMessageToFolder(account, target, folder));
      const updated = inboxMessageRepository.update(req.params.id, {
        folder,
        // Remember the mailbox the message now lives in, so the next star or
        // move addresses it instead of the folder it came from.
        ...defined(
          'providerFolder',
          outcome.applied ? (outcome.destinationPath ?? existing.providerFolder) : existing.providerFolder,
        ),
        updatedAt: now(),
      });
      respond(res, { ...(updated ?? existing), mailbox: outcome });
    } catch (error) {
      fail(res, error);
    }
  });

  // Download one attachment (fetched from the mailbox on demand, never cached)
  router.get('/messages/:id/attachments/:index', async (req, res) => {
    try {
      const message = inboxMessageRepository.list().find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);

      const account = emailSyncService.getEmailAccount(message.accountId);
      if (!account) return fail(res, 'Account not found', 404);

      const result = await fetchMessageAttachment(
        account,
        message as unknown as ActionTarget,
        Number(req.params.index),
      );
      if (!result.attachment) return fail(res, result.warning ?? 'Attachment not available', 404);

      const { filename, mimeType, content } = result.attachment;
      const fallbackName = filename.replace(/["\\\r\n]/g, '_');
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
      res.setHeader('Content-Length', String(content.length));
      res.send(content);
    } catch (error) {
      fail(res, error);
    }
  });

  // Inbox summary (unread/starred counts + per-account breakdown)
  router.get('/summary', async (_req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const totalUnread = messages.filter((m) => !m.read).length;
      const totalStarred = messages.filter((m) => m.starred).length;
      const accounts = inboxAccountRepository.list();
      const accountSummaries = accounts.map((account) => {
        const accountMessages = messages.filter((m) => m.accountId === account.id);
        return {
          accountId: account.id,
          label: account.label,
          provider: account.provider,
          unread: accountMessages.filter((m) => !m.read).length,
        };
      });
      respond(res, { totalUnread, totalStarred, accounts: accountSummaries });
    } catch (error) {
      fail(res, error);
    }
  });

  // ============================================
  // Email Sync Routes
  // ============================================

  // Test IMAP/SMTP connection
  router.post('/accounts/test', async (req, res) => {
    try {
      const config = req.body as Record<string, unknown>;
      // A candidate account can be tested straight after "Sign in with Microsoft"
      // by referencing the in-flight OAuth session.
      const withTokens = emailOAuthService.applySession(
        typeof config.oauthSessionId === 'string' ? config.oauthSessionId : undefined,
        config as unknown as EmailAccountConfig,
      );
      const result = await emailSyncService.testConnection(withTokens);
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Add email account
  router.post('/accounts', async (req, res) => {
    try {
      const config = req.body as Record<string, unknown>;
      const sessionId = typeof config.oauthSessionId === 'string' ? config.oauthSessionId : undefined;
      const calendarSessionId =
        typeof config.calendarOAuthSessionId === 'string' ? config.calendarOAuthSessionId : undefined;
      const reconciled = reconcileAuthMethod(
        emailOAuthService.applySession(sessionId, normalizeAccountPayload(config)),
      );
      // The calendar consent is applied after the mail policy has run, so its
      // Graph-scoped fields are never rewritten as if they were mail auth.
      const account = emailOAuthService.applyCalendarSession(calendarSessionId, reconciled);
      emailSyncService.saveEmailAccount(account);
      // Tokens now live with the account; the sign-in sessions are done.
      emailOAuthService.releaseSession(sessionId);
      emailOAuthService.releaseSession(calendarSessionId);
      // Start live updates (plus the polling fallback) for the new mailbox.
      restartAccountSync(account);
      respond(res, account, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // Update email account
  router.put('/accounts/:id', async (req, res) => {
    try {
      const existing = emailSyncService.getEmailAccount(req.params.id);
      if (!existing) return fail(res, 'Account not found', 404);
      const { oauthSessionId, calendarOAuthSessionId, ...updates } = req.body as Record<string, unknown>;
      const merged = emailOAuthService.applySession(typeof oauthSessionId === 'string' ? oauthSessionId : undefined, {
        ...existing,
        ...updates,
        id: req.params.id,
        // An edit can change credentials, ports and sync settings — never which project the mailbox
        // belongs to. Pinned after the spread, so a stale client cannot re-scope it either.
        projectId: existing.projectId,
      } as EmailAccountConfig);
      const reconciled: EmailAccountConfig = reconcileAuthMethod({
        ...merged,
        updatedAt: new Date().toISOString(),
      });
      // Applied after reconciliation so the calendar fields are never part of the
      // mail auth policy it rewrites.
      const updated = emailOAuthService.applyCalendarSession(
        typeof calendarOAuthSessionId === 'string' ? calendarOAuthSessionId : undefined,
        reconciled,
      );
      emailSyncService.saveEmailAccount(updated);
      if (typeof oauthSessionId === 'string') emailOAuthService.releaseSession(oauthSessionId);
      if (typeof calendarOAuthSessionId === 'string') emailOAuthService.releaseSession(calendarOAuthSessionId);
      // Settings may have changed (interval, sync disabled, new token): re-apply.
      restartAccountSync(updated);
      respond(res, updated);
    } catch (error) {
      fail(res, error);
    }
  });

  // Delete email account
  router.delete('/accounts/:id', async (req, res) => {
    try {
      const accounts = inboxAccountRepository.list();
      const filtered = accounts.filter((a) => a.id !== req.params.id);
      if (filtered.length === accounts.length) return fail(res, 'Account not found', 404);
      inboxAccountRepository.replace(filtered);
      // Drop the live connection and the poll for the removed mailbox.
      stopAccountSync(req.params.id);
      respond(res, { success: true });
    } catch (error) {
      fail(res, error);
    }
  });

  // Live-sync state per account (IMAP IDLE watch vs. polling fallback)
  router.get('/watchers', async (_req, res) => {
    try {
      respond(res, emailWatcher.statuses());
    } catch (error) {
      fail(res, error);
    }
  });

  // Trigger sync for an account
  router.post('/accounts/:id/sync', async (req, res) => {
    try {
      const result = await emailSyncService.syncAccount(req.params.id);
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // ============================================
  // OAuth2 / Modern Auth (device-code sign-in)
  // ============================================

  // Begin a device-code sign-in. The response never contains tokens.
  router.post('/oauth/:provider/device/start', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        clientId?: string;
        clientSecret?: string;
        tenant?: string;
        purpose?: string;
      };
      const challenge = await emailOAuthService.startDeviceCode({
        provider: req.params.provider as EmailOAuthProviderId,
        clientId: body.clientId ?? '',
        // Only a confidential client needs this (Google's TV/limited-input flow); the service
        // refuses a sign-in it cannot finish rather than dropping it at the token endpoint.
        ...defined('clientSecret', body.clientSecret),
        ...defined('tenant', body.tenant as EmailOAuthTenant | undefined),
        // `calendar` asks for the calendar scopes instead of the mail ones: AAD
        // issues one token per resource, so the mail token cannot call Graph.
        ...defined('purpose', body.purpose === 'calendar' ? ('calendar' as const) : undefined),
      });
      respond(res, challenge);
    } catch (error) {
      const status = error instanceof EmailOAuthError ? 400 : 500;
      fail(res, error, status);
    }
  });

  // Poll an in-flight sign-in until the user finishes entering the code.
  router.post('/oauth/:provider/device/poll', async (req, res) => {
    try {
      const { sessionId } = (req.body ?? {}) as { sessionId?: string };
      if (!sessionId) return fail(res, 'A sessionId is required', 400);
      respond(res, await emailOAuthService.pollDeviceCode(sessionId));
    } catch (error) {
      fail(res, error);
    }
  });

  // Abandon an in-flight sign-in.
  router.delete('/oauth/sessions/:sessionId', async (req, res) => {
    try {
      emailOAuthService.releaseSession(req.params.sessionId);
      respond(res, { success: true });
    } catch (error) {
      fail(res, error);
    }
  });

  // Force a token refresh for a saved account (e.g. after a sign-in error).
  router.post('/accounts/:id/oauth/refresh', async (req, res) => {
    try {
      const account = emailSyncService.getEmailAccount(req.params.id);
      if (!account) return fail(res, 'Account not found', 404);
      // Force a refresh by presenting the account with no cached token.
      const stale: EmailAccountConfig = { ...account };
      delete stale.oauthAccessToken;
      delete stale.oauthTokenExpiry;
      const { account: refreshed, refreshed: didRefresh } = await emailOAuthService.ensureFreshToken(stale);
      if (didRefresh) emailSyncService.saveEmailAccount(refreshed);
      respond(res, { refreshed: didRefresh, expiresAt: refreshed.oauthTokenExpiry, error: refreshed.lastError });
    } catch (error) {
      fail(res, error);
    }
  });

  // Sync all accounts
  router.post('/sync-all', async (_req, res) => {
    try {
      const results = await emailSyncService.syncAllAccounts();
      const summary: Record<string, unknown> = {};
      results.forEach((result, accountId) => {
        summary[accountId] = result;
      });
      respond(res, summary);
    } catch (error) {
      fail(res, error);
    }
  });

  // Get full message body
  router.get('/messages/:id', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      respond(res, message);
    } catch (error) {
      fail(res, error);
    }
  });

  // Compose and send email
  router.post('/compose', async (req, res) => {
    try {
      const account = emailSyncService.getEmailAccount(req.body.accountId);
      if (!account) return fail(res, 'Account not found', 404);
      const result = await emailSendService.sendEmail(account, req.body);
      if (!result.success) return fail(res, result.error || 'Send failed', 400);
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Schedule email
  router.post('/schedule', async (req, res) => {
    try {
      const { accountId, scheduledAt, ...composeRequest } = req.body;
      const scheduled = await emailSendService.scheduleEmail(accountId, composeRequest, scheduledAt);
      respond(res, scheduled, 201);
    } catch (error) {
      fail(res, error);
    }
  });

  // Get scheduled emails
  router.get('/scheduled', async (_req, res) => {
    try {
      const scheduled = emailSendService.getScheduledEmails();
      respond(res, scheduled);
    } catch (error) {
      fail(res, error);
    }
  });

  // Reschedule (or edit) an email that has not gone out yet
  router.put('/scheduled/:id', async (req, res) => {
    try {
      const scheduled = emailSendService.getScheduledEmails().find((email) => email.id === req.params.id);
      if (!scheduled) return fail(res, 'Scheduled email not found', 404);
      if (scheduled.status !== 'pending') {
        return fail(res, `That email was already ${scheduled.status}, so it cannot be changed.`, 400);
      }

      const { scheduledAt, ...composeRequest } = req.body as { scheduledAt?: string } & Record<string, unknown>;
      const when = scheduledAt ?? scheduled.scheduledAt;
      if (Number.isNaN(Date.parse(when))) return fail(res, 'A valid scheduledAt time is required', 400);

      const updated = emailSendService.updateScheduledEmail(req.params.id, {
        scheduledAt: when,
        composeRequest: { ...scheduled.composeRequest, ...composeRequest, accountId: scheduled.accountId },
      });
      if (!updated) return fail(res, 'Scheduled email is no longer pending', 409);
      respond(res, updated);
    } catch (error) {
      fail(res, error);
    }
  });

  // Cancel scheduled email
  router.delete('/scheduled/:id', async (req, res) => {
    try {
      const cancelled = emailSendService.cancelScheduledEmail(req.params.id);
      if (!cancelled) return fail(res, 'Scheduled email not found', 404);
      respond(res, { success: true });
    } catch (error) {
      fail(res, error);
    }
  });

  // ============================================
  // Email Assistant (AI) Routes
  // ============================================

  // Summarize a message
  router.post('/messages/:id/summarize', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      const result = await emailAIService.summarizeMessage(
        message as unknown as InboxMessage,
        emailAIOptionsFromBody(req.body),
      );
      respond(res, result);
    } catch (error) {
      fail(res, error);
    }
  });

  // Generate smart-reply options
  router.post('/messages/:id/smart-replies', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      const style = req.body?.style;
      const result = await emailAIService.generateSmartReplies(
        message as unknown as InboxMessage,
        style ? (style as WritingStyle) : undefined,
        emailAIOptionsFromBody(req.body),
      );
      respond(res, result as SmartReplyOption[]);
    } catch (error) {
      fail(res, error);
    }
  });

  // Classify a message
  router.post('/messages/:id/classify', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      const result = await emailAIService.classifyMessage(
        message as unknown as InboxMessage,
        emailAIOptionsFromBody(req.body),
      );
      respond(res, result as EmailClassification);
    } catch (error) {
      fail(res, error);
    }
  });

  // Extract writing style for an account
  router.get('/accounts/:id/style', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const sentMessages = messages
        .filter((m) => m.accountId === req.params.id && m.folder === 'sent')
        .slice(0, 20) as unknown as InboxMessage[];
      const style = await emailAIService.extractWritingStyle(req.params.id, sentMessages);
      respond(res, style as WritingStyle);
    } catch (error) {
      fail(res, error);
    }
  });

  // Translate a message
  router.post('/messages/:id/translate', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      const targetLanguage = (req.body?.targetLanguage as string) || 'English';
      const translated = await emailAIService.translateMessage(
        message as unknown as InboxMessage,
        targetLanguage,
        emailAIOptionsFromBody(req.body),
      );
      respond(res, { translated });
    } catch (error) {
      fail(res, error);
    }
  });

  // Get conversation thread
  router.get('/messages/:id/thread', async (req, res) => {
    try {
      const messages = inboxMessageRepository.list();
      const message = messages.find((m) => m.id === req.params.id);
      if (!message) return fail(res, 'Message not found', 404);
      const turns = emailAIService.parseThread(message as unknown as InboxMessage);
      respond(res, turns as EmailThreadTurn[]);
    } catch (error) {
      fail(res, error);
    }
  });

  // Get cached AI summary for a message
  router.get('/messages/:id/summary', async (req, res) => {
    try {
      const cached = emailAIService.getCachedSummary(req.params.id);
      respond(res, cached);
    } catch (error) {
      fail(res, error);
    }
  });

  return router;
}
