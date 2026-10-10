import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SMTP_SSL_PORT,
  DEFAULT_SMTP_STARTTLS_PORT,
  buildSmtpTransportConfig,
  hasOAuthToken,
  normalizeEmailError,
  validateEmailAccountConfig,
} from './emailAuth.js';

/**
 * The pure SMTP + error-mapping rules. IMAP now goes through imapflow, so its
 * option builder is tested in `imapClient.test.ts`, next to the client it
 * configures.
 */
const outlookBase = {
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl' as const,
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecurity: 'starttls' as const,
};

describe('hasOAuthToken', () => {
  it('only accepts non-empty token strings', () => {
    expect(hasOAuthToken({ oauthAccessToken: 'abc' })).toBe(true);
    expect(hasOAuthToken({ oauthAccessToken: '' })).toBe(false);
    expect(hasOAuthToken({})).toBe(false);
    expect(hasOAuthToken(undefined)).toBe(false);
  });
});

describe('buildSmtpTransportConfig', () => {
  it('uses STARTTLS by default and a password for basic accounts', () => {
    const transport = buildSmtpTransportConfig({ ...outlookBase, smtpPassword: 'pw' });

    expect(transport).toEqual({
      host: 'smtp.office365.com',
      port: DEFAULT_SMTP_STARTTLS_PORT,
      secure: false,
      requireTLS: true,
      auth: { user: 'brandon@contoso.com', pass: 'pw' },
    });
  });

  it('uses implicit TLS on 465 for ssl accounts', () => {
    const transport = buildSmtpTransportConfig({
      ...outlookBase,
      smtpSecurity: 'ssl',
      smtpPort: undefined,
      smtpPassword: 'pw',
    });

    expect(transport.secure).toBe(true);
    expect(transport.requireTLS).toBe(false);
    expect(transport.port).toBe(DEFAULT_SMTP_SSL_PORT);
  });

  it('switches to nodemailer OAuth2 auth when a token is present', () => {
    const transport = buildSmtpTransportConfig({ ...outlookBase, oauthAccessToken: 'token-abc' });

    expect(transport.auth).toEqual({ type: 'OAuth2', user: 'brandon@contoso.com', accessToken: 'token-abc' });
  });
});

describe('normalizeEmailError', () => {
  it('classifies the Outlook basic-auth refusal as requiring Modern Auth', () => {
    const info = normalizeEmailError(
      'AUTHENTICATE failed. Provided authentication mechanism is not supported.',
      'outlook',
    );

    expect(info.code).toBe('modern-auth-required');
    expect(info.message).toMatch(/Microsoft retired basic authentication/);
    expect(info.message).not.toMatch(/rejected these credentials/);
    expect(info.helpUrl).toBeTruthy();
  });

  it('points Google users at app passwords', () => {
    const info = normalizeEmailError('Invalid credentials (Failure)', 'gmail');
    expect(info.code).toBe('invalid-credentials');
    expect(info.message).toMatch(/app password/i);
  });

  it('explains SMTP AUTH being disabled separately from IMAP auth failures', () => {
    const info = normalizeEmailError(
      '535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled',
      'outlook',
    );
    expect(info.code).toBe('smtp-auth-disabled');
    expect(info.message).toMatch(/SMTP AUTH disabled/);
  });

  it('never blames basic-auth retirement when the server just refuses password logins', () => {
    // This text is produced by the *client* when the server advertises
    // LOGINDISABLED; it says nothing about OAuth being required or missing.
    const info = normalizeEmailError('Logging in is disabled on this server', 'outlook');

    expect(info.code).toBe('imap-login-disabled');
    expect(info.message).toMatch(/refuses password logins/);
    expect(info.message).not.toMatch(/retired basic authentication/);
  });

  it('separates a refused mailbox from a wrong credential', () => {
    const info = normalizeEmailError('NO User is authenticated but not connected.', 'outlook');

    expect(info.code).toBe('mailbox-imap-disabled');
    expect(info.message).toMatch(/IMAP is not enabled/);
    expect(info.message).toMatch(/Set-CASMailbox -ImapEnabled/);
    expect(info.message).not.toMatch(/rejected these credentials/);
    expect(info.helpUrl).toBeTruthy();
  });

  it('maps network-level failures to actionable advice', () => {
    expect(normalizeEmailError('getaddrinfo ENOTFOUND imap.example.com').code).toBe('host-not-found');
    expect(normalizeEmailError('Connection timed out').code).toBe('timeout');
    expect(normalizeEmailError('connect ECONNREFUSED 127.0.0.1:993').code).toBe('unreachable');
    expect(normalizeEmailError('self signed certificate in certificate chain', 'email').code).toBe('tls-certificate');
  });

  it('keeps the raw text for unknown failures and never returns empty advice', () => {
    expect(normalizeEmailError('weird server explosion').code).toBe('unknown');
    expect(normalizeEmailError('weird server explosion').message).toBe('weird server explosion');
    expect(normalizeEmailError(undefined).message).toMatch(/Check the server address/);
  });
});

describe('validateEmailAccountConfig', () => {
  it('accepts a complete OAuth account with no password', () => {
    expect(validateEmailAccountConfig({ ...outlookBase, oauthAccessToken: 'token' })).toEqual([]);
  });

  it('requires credentials for the sync and send paths', () => {
    const warnings = validateEmailAccountConfig({ imapHost: '', smtpHost: 'smtp.example.com' });
    expect(warnings.some((warning) => /IMAP server address/.test(warning))).toBe(true);
    expect(warnings.some((warning) => /SMTP password/.test(warning))).toBe(true);
  });

  it('warns that OAuth2 cannot run over an unencrypted socket', () => {
    const warnings = validateEmailAccountConfig({ ...outlookBase, imapSecurity: 'none', oauthAccessToken: 'token' });
    expect(warnings.some((warning) => /OAuth2 requires SSL or STARTTLS/.test(warning))).toBe(true);
  });

  it('warns when OAuth2 is selected but no sign-in has completed', () => {
    const warnings = validateEmailAccountConfig({ ...outlookBase, authMethod: 'oauth2' });
    expect(warnings.some((warning) => /no sign-in has been completed/.test(warning))).toBe(true);
  });
});
