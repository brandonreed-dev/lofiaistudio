import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IMAP_SSL_PORT,
  DEFAULT_IMAP_STARTTLS_PORT,
} from './emailAuth.js';
import {
  IMAP_TEST_TIMEOUT_MS,
  buildImapClientOptions,
  describeCapabilities,
} from './imapClient.js';

/**
 * The connection options that decide whether an Outlook OAuth account can work
 * at all. The interesting case is the bearer token: it must reach imapflow as
 * `auth.accessToken` (the client builds the SASL XOAUTH2 string itself), and it
 * must never be accompanied by a password that would invite a `LOGIN`.
 */
const outlookBase = {
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl' as const,
};

describe('buildImapClientOptions', () => {
  it('uses implicit TLS on 993 with a password for basic accounts', () => {
    const options = buildImapClientOptions({
      ...outlookBase,
      imapUsername: 'brandon@contoso.com',
      imapPassword: 'hunter2',
    });

    expect(options).toMatchObject({
      host: 'outlook.office365.com',
      port: DEFAULT_IMAP_SSL_PORT,
      secure: true,
      doSTARTTLS: false,
      auth: { user: 'brandon@contoso.com', pass: 'hunter2' },
    });
  });

  it('passes the bearer token as accessToken, and no password at all', () => {
    const options = buildImapClientOptions({ ...outlookBase, oauthAccessToken: 'token-123' });

    expect(options.auth).toMatchObject({ user: 'brandon@contoso.com', accessToken: 'token-123' });
    expect(options.auth?.pass).toBeUndefined();
  });

  it('falls back to the email address when no IMAP username is set', () => {
    expect(buildImapClientOptions(outlookBase).auth?.user).toBe('brandon@contoso.com');
  });

  it('upgrades plaintext sockets for STARTTLS instead of ignoring the setting', () => {
    const options = buildImapClientOptions({
      ...outlookBase,
      imapSecurity: 'starttls',
      imapPort: undefined,
      imapPassword: 'pw',
    });

    expect(options.secure).toBe(false);
    expect(options.doSTARTTLS).toBe(true);
    expect(options.port).toBe(DEFAULT_IMAP_STARTTLS_PORT);
  });

  it('never negotiates STARTTLS for an unencrypted account', () => {
    const options = buildImapClientOptions({ ...outlookBase, imapSecurity: 'none', imapPassword: 'pw' });

    // `undefined` would mean "upgrade if available", which `none` must not do.
    expect(options.doSTARTTLS).toBe(false);
    expect(options.tls).toEqual({ rejectUnauthorized: false });
  });

  it('keeps certificate validation strict by default and opt-out on request', () => {
    expect(buildImapClientOptions(outlookBase).tls).toBeUndefined();
    expect(buildImapClientOptions({ ...outlookBase, allowInvalidCert: true }).tls).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('bounds every attempt with the caller\'s timeout and stays quiet in logs', () => {
    const options = buildImapClientOptions(outlookBase, { timeoutMs: 5_000 });

    expect(options.connectionTimeout).toBe(5_000);
    expect(options.greetingTimeout).toBe(5_000);
    expect(options.socketTimeout).toBe(5_000);
    expect(buildImapClientOptions(outlookBase).connectionTimeout).toBe(IMAP_TEST_TIMEOUT_MS);
    expect(options.logger).toBe(false);
  });

  it('announces a client id rather than letting Exchange guess', () => {
    expect(buildImapClientOptions(outlookBase).clientInfo).toMatchObject({ name: expect.any(String) });
  });
});

describe('describeCapabilities', () => {
  it('flags the capability that made XOAUTH2 impossible for node-imap', () => {
    // Verbatim pre-auth capabilities of an Exchange mailbox.
    const capabilities = [
      'IMAP4',
      'IMAP4rev1',
      'AUTH=PLAIN',
      'AUTH=XOAUTH2',
      'SASL-IR',
      'UIDPLUS',
      'ID',
      'UNSELECT',
      'CHILDREN',
      'IDLE',
      'NAMESPACE',
      'LITERAL+',
      'LOGINDISABLED',
    ];

    expect(describeCapabilities(capabilities)).toEqual({
      capabilities,
      logindisabledAdvertised: true,
      serverSupportsXoauth2: true,
    });
  });

  it('reports a missing OAuth mechanism instead of leaving it undefined', () => {
    expect(describeCapabilities(['IMAP4rev1', 'AUTH=PLAIN', 'LOGINDISABLED'])).toMatchObject({
      logindisabledAdvertised: true,
      serverSupportsXoauth2: false,
    });
  });

  it('accepts the legacy AUTH=XOAUTH spelling', () => {
    expect(describeCapabilities(['AUTH=XOAUTH']).serverSupportsXoauth2).toBe(true);
  });

  it('returns nothing when the capability list is unknown', () => {
    expect(describeCapabilities(undefined)).toEqual({});
    expect(describeCapabilities([])).toEqual({});
  });
});
