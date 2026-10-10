/**
 * emailAuth.ts
 *
 * Pure builders + diagnostics for email authentication.
 *
 * Extracted from `EmailSyncService` so that connection setup never drifts
 * between the sync path, the send path and the "Test connection" path, and so
 * the rules are unit-testable without touching a socket (see `emailAuth.test.ts`).
 */

import { defined, emailAuthGuidance } from '@lofiaistudio/shared';
import type { EmailAccountConfig } from '@lofiaistudio/shared';

export const DEFAULT_IMAP_SSL_PORT = 993;
export const DEFAULT_IMAP_STARTTLS_PORT = 143;
export const DEFAULT_SMTP_SSL_PORT = 465;
export const DEFAULT_SMTP_STARTTLS_PORT = 587;

/** Subset of the account config needed to build an SMTP transport. */
export type SmtpAccountFields = Pick<
  EmailAccountConfig,
  | 'smtpHost'
  | 'smtpPort'
  | 'smtpSecurity'
  | 'smtpUsername'
  | 'smtpPassword'
  | 'email'
  | 'oauthAccessToken'
  | 'allowInvalidCert'
>;

export interface SmtpAuthConfig {
  user: string;
  pass?: string;
  type?: 'OAuth2';
  accessToken?: string;
}

export interface SmtpTransportConfig {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth: SmtpAuthConfig;
  tls?: { rejectUnauthorized: boolean };
}

/** True when the account is configured for Modern Auth (OAuth2) instead of a password. */
export function hasOAuthToken(account: { oauthAccessToken?: string } | undefined): boolean {
  return typeof account?.oauthAccessToken === 'string' && account.oauthAccessToken.length > 0;
}

/** TLS overrides shared by the IMAP and SMTP builders. */
export function tlsOptionsFor(fields: { imapSecurity?: string; smtpSecurity?: string; allowInvalidCert?: boolean }) {
  const security = fields.imapSecurity ?? fields.smtpSecurity ?? 'ssl';
  // A `none` account is already sending credentials in the clear; opting into
  // invalid certificates is the only way a self-signed local server can work.
  return security === 'none' || fields.allowInvalidCert ? { rejectUnauthorized: false } : undefined;
}

/** Build the `nodemailer` transport options for an account. */
export function buildSmtpTransportConfig(config: Partial<SmtpAccountFields>): SmtpTransportConfig {
  const security = config.smtpSecurity ?? 'starttls';
  const user = config.smtpUsername || config.email || '';
  const port = config.smtpPort ?? (security === 'ssl' ? DEFAULT_SMTP_SSL_PORT : DEFAULT_SMTP_STARTTLS_PORT);

  const transport: SmtpTransportConfig = {
    host: config.smtpHost ?? '',
    port,
    secure: security === 'ssl',
    requireTLS: security === 'starttls',
    auth: hasOAuthToken(config)
      ? { type: 'OAuth2', user, accessToken: config.oauthAccessToken as string }
      : { user, pass: config.smtpPassword ?? '' },
  };

  const tlsOptions = tlsOptionsFor(config);
  if (tlsOptions) transport.tls = tlsOptions;

  return transport;
}

// ── Diagnostics ──

export type EmailErrorCode =
  | 'modern-auth-required'
  | 'imap-login-disabled'
  | 'mailbox-imap-disabled'
  | 'invalid-credentials'
  | 'smtp-auth-disabled'
  | 'host-not-found'
  | 'unreachable'
  | 'timeout'
  | 'tls-certificate'
  | 'unknown';

export interface EmailErrorInfo {
  code: EmailErrorCode;
  message: string;
  helpUrl?: string;
}

interface ErrorRule {
  code: EmailErrorCode;
  pattern: RegExp;
}

/**
 * Ordered so the most actionable diagnosis wins.
 *
 * Three Exchange-specific answers are easy to confuse and must not be:
 *
 * - `AUTHENTICATE failed. Provided authentication mechanism is not supported.`
 *   → basic auth is retired, the account needs the OAuth sign-in.
 * - `User is authenticated but not connected.` → the *token was accepted*, then
 *   the mailbox refused IMAP: a mailbox/tenant setting, not a credential problem.
 * - `SmtpClientAuthentication is disabled for the Mailbox` → an admin policy that
 *   only affects SMTP; the sign-in itself is fine.
 */
const ERROR_RULES: ErrorRule[] = [
  {
    code: 'smtp-auth-disabled',
    pattern:
      /smtp auth is disabled|smtpclientauthenticationdisabled|client was not authenticated|530[ -]5\.7\.139|smtp.*disabled/i,
  },
  { code: 'mailbox-imap-disabled', pattern: /user is authenticated but not connected|not connected to the mailbox/i },
  // The plaintext LOGIN command is refused. Exchange advertises LOGINDISABLED
  // once basic auth is retired; a *password* account is a dead end here.
  { code: 'imap-login-disabled', pattern: /logindisabled|logging in is disabled|no supported authentication/i },
  { code: 'modern-auth-required', pattern: /mechanism is not supported|basic authentication/i },
  { code: 'tls-certificate', pattern: /self[ -]?signed|certificate|unable to verify|err_tls|ssl routines/i },
  {
    code: 'invalid-credentials',
    pattern:
      /invalid credentials|invalid login|authenticate failed|authentication failed|login failed|auth failed|bad credentials/i,
  },
  { code: 'host-not-found', pattern: /getaddrinfo|enotfound|eai_again|no such host|host not found/i },
  { code: 'timeout', pattern: /timed out|timeout|etimeout/i },
  {
    code: 'unreachable',
    pattern:
      /econnrefused|econnreset|epipe|ehostunreach|enetunreach|connection refused|connection closed|unable to connect/i,
  },
];

const GENERIC_SUMMARY = 'Check the server address, port and encryption mode, then try again.';

/**
 * Turn a raw IMAP/SMTP failure into an actionable message plus a stable code the
 * UI can branch on. The original error text is preserved in the message tail so
 * nothing is lost for debugging.
 */
export function normalizeEmailError(raw: string | undefined | null, provider?: string | null): EmailErrorInfo {
  const original = (raw ?? '').trim();
  const guidance = emailAuthGuidance(provider);
  const rule = ERROR_RULES.find((candidate) => candidate.pattern.test(original));

  switch (rule?.code) {
    case 'smtp-auth-disabled':
      return {
        code: 'smtp-auth-disabled',
        message:
          'The mail server has SMTP AUTH disabled for this mailbox, so sending is blocked. A Microsoft 365 admin can enable it per mailbox with Set-CASMailbox -SmtpClientAuthenticationDisabled $false.',
        helpUrl:
          'https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/authenticated-client-smtp-submission',
      };
    case 'mailbox-imap-disabled':
      return {
        code: 'mailbox-imap-disabled',
        message:
          'The server accepted the sign-in but would not open the mailbox, which means IMAP is not enabled for it. Turn IMAP on for the mailbox (Microsoft 365: the mailbox\'s email apps, or Set-CASMailbox -ImapEnabled $true; Outlook.com: Settings → Mail → Sync email → "Let devices and apps use IMAP"), wait a few minutes, then sync again.',
        helpUrl: 'https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/pop-imap/pop-imap',
      };
    case 'imap-login-disabled':
      return {
        code: 'imap-login-disabled',
        message:
          'The mail server refuses password logins (it advertises LOGINDISABLED), which is how providers retire basic authentication. Connect this account with the OAuth sign-in instead of a password.',
        ...defined('helpUrl', guidance.helpUrl),
      };
    case 'modern-auth-required':
      return {
        code: 'modern-auth-required',
        message: guidance.requiresOAuth
          ? guidance.summary
          : `${guidance.summary}${guidance.supportsAppPassword ? ' If you already use an app password, double-check it was copied without spaces.' : ''}`,
        ...defined('helpUrl', guidance.helpUrl),
      };
    case 'tls-certificate':
      return {
        code: 'tls-certificate',
        message: `The TLS certificate for the mail server could not be verified. For a self-hosted server, enable "Allow invalid certificate". (${original})`,
      };
    case 'invalid-credentials':
      return {
        code: 'invalid-credentials',
        message: `The server rejected these credentials. ${guidance.supportsAppPassword ? 'If your provider requires an app password, generate one and use it here instead of your account password.' : 'Use a valid access token for this provider.'}`,
      };
    case 'host-not-found':
      return {
        code: 'host-not-found',
        message: `The mail server host could not be resolved. Check the server address. (${original})`,
      };
    case 'timeout':
      return {
        code: 'timeout',
        message: `The connection timed out. Check the host, the port/encryption mode and your network. (${original})`,
      };
    case 'unreachable':
      return {
        code: 'unreachable',
        message: `The mail server did not accept the connection. Check the port/encryption mode and any firewall. (${original})`,
      };
    default:
      return { code: 'unknown', message: original || GENERIC_SUMMARY };
  }
}

/**
 * Non-fatal configuration problems for a candidate account. Returned to the UI
 * so a save/test can warn before the server is contacted.
 */
export function validateEmailAccountConfig(config: Partial<EmailAccountConfig>): string[] {
  const warnings: string[] = [];
  const oauth = hasOAuthToken(config);

  if (!config.imapHost) warnings.push('An IMAP server address is required.');
  if (!config.imapUsername && !config.email) warnings.push('An IMAP username (or email address) is required.');
  if (!oauth && !config.imapPassword) warnings.push('An IMAP password is required, or connect with OAuth.');

  // Modern Auth selected without a completed sign-in: the connection would go out
  // with no credentials at all, so say so instead of letting it fail at the socket.
  if (config.authMethod === 'oauth2' && !oauth) {
    warnings.push('OAuth2 is selected but no sign-in has been completed — finish the sign-in or switch to a password.');
  }

  if (oauth && config.imapSecurity === 'none') {
    warnings.push(
      'OAuth2 requires SSL or STARTTLS — an unencrypted connection cannot complete the handshake. Consider using an app password instead.',
    );
  }

  if (config.smtpHost && !oauth && !config.smtpPassword) {
    warnings.push('An SMTP password is required to send mail, or connect with OAuth.');
  }

  return warnings;
}
