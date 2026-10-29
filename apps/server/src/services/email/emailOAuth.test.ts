import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EmailOAuthError,
  EmailOAuthService,
  OAUTH_PROVIDERS,
  emailFromToken,
  inspectAccessToken,
  mailboxFromIdToken,
  validateMailToken,
} from './emailOAuth.js';
import type { EmailAccountConfig } from '@lofiaistudio/shared';

const CLIENT_ID = '11111111-2222-3333-4444-555555555555';

const jsonResponse = (payload: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => payload }) as Response;

const idTokenFor = (email: string) =>
  ['header', Buffer.from(JSON.stringify({ preferred_username: email }), 'utf8').toString('base64url'), 'sig'].join('.');

const account = (overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig => ({
  id: 'acc-1',
  provider: 'outlook',
  label: 'Work',
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: 'brandon@contoso.com',
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: 'brandon@contoso.com',
  syncEnabled: true,
  syncIntervalMinutes: 5,
  status: 'connected',
  createdAt: '2024-01-15T12:00:00.000Z',
  updatedAt: '2024-01-15T12:00:00.000Z',
  ...overrides,
});

let fetchMock: ReturnType<typeof vi.fn>;
let service: EmailOAuthService;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  service = new EmailOAuthService();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('provider configuration', () => {
  it('requests the IMAP and SMTP scopes Microsoft requires', () => {
    expect(OAUTH_PROVIDERS.microsoft.scopes).toEqual(
      expect.arrayContaining([
        'offline_access',
        'https://outlook.office.com/IMAP.AccessAsUser.All',
        'https://outlook.office.com/SMTP.Send',
      ]),
    );
    expect(OAUTH_PROVIDERS.microsoft.deviceCodeSupported).toBe(true);
  });

  it('requests openid so the token response carries the mailbox identity', () => {
    // Without `openid` Microsoft can omit the id_token, which used to leave the
    // account modal signed in but with no address filled in.
    expect(OAUTH_PROVIDERS.microsoft.scopes).toEqual(expect.arrayContaining(['openid', 'profile', 'email']));
  });
});

describe('emailFromToken', () => {
  it('prefers the id_token but falls back to the access token claims', () => {
    const accessToken = [
      'h',
      Buffer.from(JSON.stringify({ upn: 'brandon@outlook.com' })).toString('base64url'),
      's',
    ].join('.');

    expect(emailFromToken(accessToken)).toBe('brandon@outlook.com');
    expect(emailFromToken(accessToken, idTokenFor('other@outlook.com'))).toBe('other@outlook.com');
    expect(emailFromToken(undefined)).toBeUndefined();
    expect(emailFromToken('opaque-token')).toBeUndefined();
  });
});

describe('mailboxFromIdToken', () => {
  it('reads the mailbox address from the token payload', () => {
    expect(mailboxFromIdToken(idTokenFor('brandon@contoso.com'))).toBe('brandon@contoso.com');
  });

  it('returns undefined for missing or malformed tokens', () => {
    expect(mailboxFromIdToken(undefined)).toBeUndefined();
    expect(mailboxFromIdToken('not-a-jwt')).toBeUndefined();
    expect(mailboxFromIdToken('a.!!!invalid!!!.c')).toBeUndefined();
  });
});

describe('startDeviceCode', () => {
  it('posts the client id and scopes to the tenant authority', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        device_code: 'device-123',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://microsoft.com/devicelogin',
        expires_in: 900,
        interval: 5,
        message: 'To sign in, use a web browser to enter the code ABCD-EFGH.',
      }),
    );

    const challenge = await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID });

    expect(challenge).toMatchObject({
      provider: 'microsoft',
      userCode: 'ABCD-EFGH',
      verificationUri: 'https://microsoft.com/devicelogin',
      intervalSeconds: 5,
    });
    expect(challenge.sessionId).toBeTruthy();
    // Tokens must never be part of the challenge handed to the browser.
    expect(JSON.stringify(challenge)).not.toMatch(/access_token|refresh_token/i);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/devicecode');
    expect(String(init.body)).toContain(`client_id=${CLIENT_ID}`);
    expect(String(init.body)).toContain('IMAP.AccessAsUser.All');
  });

  it('honours the requested tenant', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ device_code: 'd', user_code: 'u', expires_in: 60 }));

    await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID, tenant: 'consumers' });

    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/consumers/oauth2/v2.0/devicecode');
  });

  it('requires a client id before calling the provider', async () => {
    await expect(service.startDeviceCode({ provider: 'microsoft', clientId: '  ' })).rejects.toThrow(
      /client.+ID is required/i,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the client secret a confidential client needs, and refuses to start without it', async () => {
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    // Google's TV / limited-input flow is confidential: without the secret the token endpoint
    // would reject the poll, which is after the user has typed a code.
    await expect(service.startDeviceCode({ provider: 'google', clientId: CLIENT_ID })).rejects.toThrow(
      /client secret/i,
    );
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(jsonResponse({ device_code: 'd', user_code: 'u', expires_in: 60 }));
    await service.startDeviceCode({ provider: 'google', clientId: CLIENT_ID, clientSecret: 'shhh' });
    expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).toContain('client_secret=shhh');

    // Microsoft's public client never sends one.
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(jsonResponse({ device_code: 'd', user_code: 'u', expires_in: 60 }));
    await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID, clientSecret: 'ignored' });
    expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).not.toContain('client_secret');
  });

  it('falls back to the environment for the client secret', async () => {
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'from-env';
    try {
      fetchMock.mockResolvedValue(jsonResponse({ device_code: 'd', user_code: 'u', expires_in: 60 }));
      await service.startDeviceCode({ provider: 'google', clientId: CLIENT_ID });
      expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).toContain('client_secret=from-env');
    } finally {
      delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    }
  });

  it('asks Google for the calendar scope when the consent is for the calendar', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ device_code: 'd', user_code: 'u', expires_in: 60 }));

    await service.startDeviceCode({
      provider: 'google',
      clientId: CLIENT_ID,
      clientSecret: 'shhh',
      purpose: 'calendar',
    });

    const body = String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body);
    expect(body).toContain('googleapis.com%2Fauth%2Fcalendar');
    expect(body).not.toContain('mail.google.com');
  });
});

/** Start a sign-in and return its session id, with fetch primed for success. */
async function signedInSession(): Promise<string> {
  fetchMock.mockResolvedValueOnce(
    jsonResponse({ device_code: 'device-123', user_code: 'ABCD', expires_in: 900, interval: 5 }),
  );
  const challenge = await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID });
  return challenge.sessionId;
}

describe('pollDeviceCode', () => {
  it('reports pending until the user finishes, then returns the mailbox', async () => {
    const sessionId = await signedInSession();

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'authorization_pending' }, 400));
    expect(await service.pollDeviceCode(sessionId)).toEqual({ status: 'pending' });

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'slow_down' }, 400));
    expect((await service.pollDeviceCode(sessionId)).status).toBe('slow_down');

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        id_token: idTokenFor('brandon@contoso.com'),
      }),
    );
    const done = await service.pollDeviceCode(sessionId);

    expect(done.status).toBe('complete');
    expect(done.account?.email).toBe('brandon@contoso.com');
    expect(JSON.stringify(done)).not.toMatch(/access-1|refresh-1/);
  });

  it('recognises an abandoned sign-in', async () => {
    const sessionId = await signedInSession();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'access_denied' }, 400));

    expect(await service.pollDeviceCode(sessionId)).toMatchObject({ status: 'denied' });
  });

  it('recognises an expired code', async () => {
    const sessionId = await signedInSession();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'expired_token' }, 400));

    expect(await service.pollDeviceCode(sessionId)).toMatchObject({ status: 'expired' });
  });

  it('reports an unknown session instead of throwing', async () => {
    expect(await service.pollDeviceCode('does-not-exist')).toMatchObject({ status: 'expired' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces unexpected sign-in errors without leaking internals', async () => {
    const sessionId = await signedInSession();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_client', error_description: 'Bad client' }, 401));

    const result = await service.pollDeviceCode(sessionId);
    expect(result.status).toBe('error');
    expect(result.error).toMatch(/Bad client/);
  });
});

describe('applySession', () => {
  it('attaches the tokens, switches to oauth2 and drops stored passwords', async () => {
    const sessionId = await signedInSession();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 }),
    );
    await service.pollDeviceCode(sessionId);

    const applied = service.applySession(sessionId, account({ imapPassword: 'pw', smtpPassword: 'pw' }));

    expect(applied).toMatchObject({
      authMethod: 'oauth2',
      oauthProvider: 'microsoft',
      oauthClientId: CLIENT_ID,
      oauthAccessToken: 'access-1',
      oauthRefreshToken: 'refresh-1',
      status: 'connected',
    });
    expect(applied.imapPassword).toBeUndefined();
    expect(applied.smtpPassword).toBeUndefined();
  });

  it('is a no-op before the sign-in completes or without a session', async () => {
    const sessionId = await signedInSession();
    const original = account();

    expect(service.applySession(sessionId, original)).toEqual(original);
    expect(service.applySession(undefined, original)).toEqual(original);
  });

  it('releases the session once the account is saved', async () => {
    const sessionId = await signedInSession();
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: 'a', refresh_token: 'r', expires_in: 60 }));
    await service.pollDeviceCode(sessionId);

    expect(service.releaseSession(sessionId)).toBe(true);
    expect(service.hasCompletedSession(sessionId)).toBe(false);
    expect(await service.pollDeviceCode(sessionId)).toMatchObject({ status: 'expired' });
  });
});

describe('ensureFreshToken', () => {
  const oauthAccount = (overrides: Partial<EmailAccountConfig> = {}) =>
    account({
      authMethod: 'oauth2',
      oauthProvider: 'microsoft',
      oauthClientId: CLIENT_ID,
      oauthTenant: 'common',
      oauthAccessToken: 'stale-token',
      oauthRefreshToken: 'refresh-1',
      oauthTokenExpiry: new Date(Date.now() - 60_000).toISOString(),
      ...overrides,
    });

  it('leaves password accounts untouched', async () => {
    const result = await service.ensureFreshToken(account());

    expect(result.refreshed).toBe(false);
    expect(result.account.authMethod).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reuses a token that is still valid', async () => {
    const fresh = oauthAccount({ oauthTokenExpiry: new Date(Date.now() + 60 * 60_000).toISOString() });
    const result = await service.ensureFreshToken(fresh);

    expect(result.refreshed).toBe(false);
    expect(result.account.oauthAccessToken).toBe('stale-token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refreshes an expired token and keeps the new expiry', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ access_token: 'fresh-token', refresh_token: 'refresh-2', expires_in: 3600 }),
    );

    const result = await service.ensureFreshToken(oauthAccount());

    expect(result.refreshed).toBe(true);
    expect(result.account.oauthAccessToken).toBe('fresh-token');
    expect(result.account.oauthRefreshToken).toBe('refresh-2');
    expect(Date.parse(result.account.oauthTokenExpiry as string)).toBeGreaterThan(Date.now());
    expect(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).toContain('grant_type=refresh_token');
  });

  it('refreshes proactively when the token is about to lapse', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: 'fresh-token' }));
    const soon = oauthAccount({ oauthTokenExpiry: new Date(Date.now() + 60_000).toISOString() });

    expect((await service.ensureFreshToken(soon)).refreshed).toBe(true);
  });

  it('flags the account for re-authentication when the refresh token is rejected', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant', error_description: 'expired' }, 400));

    const result = await service.ensureFreshToken(oauthAccount());

    expect(result.refreshed).toBe(false);
    expect(result.account.status).toBe('needs_auth');
    expect(result.account.lastError).toMatch(/Sign in with Microsoft/);
  });

  it('reports a network failure without breaking the sync shape', async () => {
    fetchMock.mockRejectedValueOnce(new Error('socket hang up'));

    const result = await service.ensureFreshToken(oauthAccount());

    expect(result.account.status).toBe('needs_auth');
    expect(result.account.lastError).toMatch(/Could not reach the sign-in service/);
  });
});

describe('EmailOAuthError', () => {
  it('carries a stable code for callers to branch on', () => {
    const error = new EmailOAuthError('nope', 'unsupported_provider');
    expect(error.code).toBe('unsupported_provider');
    expect(error.name).toBe('EmailOAuthError');
    expect(error).toBeInstanceOf(Error);
  });
});

// ── Token inspection: diagnosing "AUTHENTICATE failed" with a valid sign-in ──

const accessToken = (claims: Record<string, unknown>) =>
  ['h', Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url'), 's'].join('.');

const graphToken = () => accessToken({ aud: 'https://graph.microsoft.com', scp: 'IMAP.AccessAsUser.All User.Read' });
const mailToken = (extra: Record<string, unknown> = {}) =>
  accessToken({ aud: 'https://outlook.office.com', scp: 'IMAP.AccessAsUser.All SMTP.Send', ...extra });

describe('inspectAccessToken', () => {
  it('reads the audience, granted scopes and expiry without the secret', () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const diagnostics = inspectAccessToken(mailToken({ tid: 'tenant-1', preferred_username: 'a@outlook.com', exp }));

    expect(diagnostics).toMatchObject({
      decodable: true,
      audience: 'https://outlook.office.com',
      scopes: ['IMAP.AccessAsUser.All', 'SMTP.Send'],
      tenantId: 'tenant-1',
      username: 'a@outlook.com',
    });
    expect(Date.parse(diagnostics.expiresAt as string)).toBeGreaterThan(Date.now());
  });

  it('includes app roles and tolerates opaque tokens', () => {
    expect(inspectAccessToken(accessToken({ aud: 'https://outlook.office.com', roles: ['Mail.Read'] })).scopes).toEqual(
      ['Mail.Read'],
    );
    expect(inspectAccessToken('opaque-token')).toEqual({ decodable: false, scopes: [] });
    expect(inspectAccessToken(undefined)).toEqual({ decodable: false, scopes: [] });
  });
});

describe('validateMailToken', () => {
  it('accepts a token issued for the mail resource', () => {
    expect(validateMailToken(mailToken(), 'microsoft').ok).toBe(true);
  });

  it('rejects a Graph-audience token and names the fix', () => {
    const result = validateMailToken(graphToken(), 'microsoft');

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/graph\.microsoft\.com/);
    expect(result.error).toMatch(/Office 365 Exchange Online/);
    expect(result.error).toMatch(/Graph-scoped token/);
    expect(result.diagnostics.audience).toBe('https://graph.microsoft.com');
  });

  it('rejects a mail-audience token that is missing the IMAP scope', () => {
    const result = validateMailToken(accessToken({ aud: 'https://outlook.office.com', scp: 'SMTP.Send' }), 'microsoft');

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/IMAP\.AccessAsUser\.All/);
  });

  it('lets opaque tokens through because they cannot be inspected', () => {
    expect(validateMailToken('opaque-token', 'microsoft').ok).toBe(true);
  });
});

describe('sign-in with a token for the wrong resource', () => {
  it('fails the poll with an actionable error instead of a working-looking sign-in', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ device_code: 'dc', user_code: 'CODE', expires_in: 900, interval: 5 }),
    );
    const { sessionId } = await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID });

    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: graphToken(), refresh_token: 'r', expires_in: 3600 }));
    const result = await service.pollDeviceCode(sessionId);

    expect(result.status).toBe('error');
    expect(result.error).toMatch(/Office 365 Exchange Online/);
    expect(result.diagnostics?.audience).toBe('https://graph.microsoft.com');
    // The device code is spent, so the session must not linger.
    expect(await service.pollDeviceCode(sessionId)).toMatchObject({ status: 'expired' });
  });

  it('reports the diagnostics when the sign-in succeeds', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ device_code: 'dc', user_code: 'CODE', expires_in: 900, interval: 5 }),
    );
    const { sessionId } = await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID });

    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: mailToken(), refresh_token: 'r', expires_in: 3600 }));
    const result = await service.pollDeviceCode(sessionId);

    expect(result.status).toBe('complete');
    expect(result.diagnostics).toMatchObject({ audience: 'https://outlook.office.com' });
  });

  it('still reports the mailbox when the response contains no id_token', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ device_code: 'dc', user_code: 'CODE', expires_in: 900, interval: 5 }),
    );
    const { sessionId } = await service.startDeviceCode({ provider: 'microsoft', clientId: CLIENT_ID });

    // No id_token: the address must come from the access token's own claims.
    const token = accessToken({
      aud: 'https://outlook.office.com',
      scp: 'IMAP.AccessAsUser.All',
      upn: 'brandon@outlook.com',
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: token, refresh_token: 'r', expires_in: 3600 }));
    const result = await service.pollDeviceCode(sessionId);

    expect(result.status).toBe('complete');
    expect(result.account?.email).toBe('brandon@outlook.com');
  });
});

describe('ensureFreshToken self-healing', () => {
  const unusable = (overrides: Record<string, unknown> = {}) =>
    account({
      authMethod: 'oauth2',
      oauthProvider: 'microsoft',
      oauthClientId: CLIENT_ID,
      oauthAccessToken: graphToken(),
      oauthRefreshToken: 'refresh-1',
      // Still valid by time, but unusable for mail.
      oauthTokenExpiry: new Date(Date.now() + 60 * 60_000).toISOString(),
      ...overrides,
    });

  it('refreshes a valid-but-unusable token so fixed permissions take effect', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: mailToken(), expires_in: 3600 }));

    const result = await service.ensureFreshToken(unusable());

    expect(result.refreshed).toBe(true);
    expect(result.account.oauthAudience).toBe('https://outlook.office.com');
    expect(result.account.status).toBe('connected');
  });

  it('flags the account when the refreshed token is still unusable', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: graphToken(), expires_in: 3600 }));

    const result = await service.ensureFreshToken(unusable());

    expect(result.refreshed).toBe(false);
    expect(result.account.status).toBe('needs_auth');
    expect(result.account.lastError).toMatch(/Office 365 Exchange Online/);
  });
});
