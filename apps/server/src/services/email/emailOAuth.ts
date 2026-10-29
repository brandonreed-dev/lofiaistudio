/**
 * emailOAuth.ts
 *
 * OAuth2 (Modern Auth) sign-in for mail providers.
 *
 * Microsoft retired basic authentication for IMAP/SMTP, so an Outlook/M365
 * mailbox can only be reached with a SASL XOAUTH2 bearer token. This service
 * runs the OAuth2 **device authorization grant** (a local, self-hosted app has
 * no browser redirect it can own), keeps the tokens server-side, and hands the
 * IMAP/SMTP builders a token that is always fresh.
 *
 * The browser only ever sees a user code and an opaque `sessionId`; access and
 * refresh tokens never leave the server (see `consumeSession`).
 */

import { randomUUID } from 'crypto';
import {
  applyPatch,
  defined,
  EMAIL_OAUTH_DEVICE_CODE_SUPPORT,
  EMAIL_OAUTH_REQUIRES_CLIENT_SECRET,
} from '@lofiaistudio/shared';
import type {
  EmailAccountConfig,
  EmailOAuthDeviceCodeChallenge,
  EmailOAuthDeviceCodePollResult,
  EmailOAuthProviderId,
  EmailOAuthPurpose,
  EmailOAuthTenant,
  EmailTokenDiagnostics,
} from '@lofiaistudio/shared';

export interface OAuthProviderConfig {
  id: EmailOAuthProviderId;
  label: string;
  /** Base authority for the device-code and token endpoints. */
  authority: (tenant: EmailOAuthTenant) => string;
  defaultTenant: EmailOAuthTenant;
  /** Space-separated scope list required by the mail protocols. */
  scopes: string[];
  /**
   * Scope list for the *calendar* sign-in.
   *
   * AAD issues one token per resource, so the Exchange-scoped mail token can
   * never call Graph — calendar access is a second consent with its own scopes.
   */
  calendarScopes: string[];
  /** False while a provider still needs an interactive redirect flow. */
  deviceCodeSupported: boolean;
  /** Whether the flow is a confidential client and needs a secret as well as an id. */
  requiresClientSecret: boolean;
  /** Environment variable the server falls back to for that secret. */
  clientSecretEnv?: string;
  docsUrl: string;
}

export const OAUTH_PROVIDERS: Record<EmailOAuthProviderId, OAuthProviderConfig> = {
  microsoft: {
    id: 'microsoft',
    label: 'Microsoft',
    authority: (tenant) => `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`,
    defaultTenant: 'common',
    scopes: [
      'openid',
      'profile',
      'email',
      'offline_access',
      'https://outlook.office.com/IMAP.AccessAsUser.All',
      'https://outlook.office.com/SMTP.Send',
    ],
    calendarScopes: ['openid', 'profile', 'email', 'offline_access', 'https://graph.microsoft.com/Calendars.ReadWrite'],
    deviceCodeSupported: EMAIL_OAUTH_DEVICE_CODE_SUPPORT.microsoft,
    requiresClientSecret: EMAIL_OAUTH_REQUIRES_CLIENT_SECRET.microsoft,
    docsUrl: 'https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code',
  },
  google: {
    id: 'google',
    label: 'Google',
    authority: () => 'https://oauth2.googleapis.com',
    defaultTenant: 'common',
    scopes: ['https://mail.google.com/'],
    calendarScopes: ['https://www.googleapis.com/auth/calendar'],
    /**
     * Kept in sync with the shared provider policy the account modal reads, so the UI can never
     * offer a sign-in the server refuses (and vice versa).
     */
    deviceCodeSupported: EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google,
    // Google's TV / limited-input flow is a confidential client: the token endpoint refuses a
    // request without the secret. The server takes it from the request, or from the environment
    // for a deployment that would rather not paste it into a browser form.
    requiresClientSecret: EMAIL_OAUTH_REQUIRES_CLIENT_SECRET.google,
    clientSecretEnv: 'GOOGLE_OAUTH_CLIENT_SECRET',
    docsUrl: 'https://developers.google.com/identity/protocols/oauth2/native-app',
  },
};

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  /** ISO timestamp; refreshed proactively before it lapses. */
  expiresAt: string;
}

interface PendingSession {
  id: string;
  provider: EmailOAuthProviderId;
  clientId: string;
  /** Present only for a confidential client (Google's TV/limited-input flow). */
  clientSecret?: string;
  tenant: EmailOAuthTenant;
  /** Which resource the consent is for; decides the scopes and the validation. */
  purpose: EmailOAuthPurpose;
  deviceCode: string;
  intervalSeconds: number;
  expiresAt: number;
  createdAt: number;
  tokens?: OAuthTokens;
  email?: string;
  diagnostics?: EmailTokenDiagnostics;
}

/** Refresh this long before the token actually expires. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
/** Cap how long an unfinished device-code session is kept in memory. */
const MAX_SESSION_MS = 30 * 60 * 1000;

export class EmailOAuthError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'EmailOAuthError';
  }
}

// ── Helpers ──

/** POST an `application/x-www-form-urlencoded` body and parse the JSON reply. */
async function postForm(url: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const body = new URLSearchParams(form).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    throw new EmailOAuthError(`Could not reach the sign-in service: ${(error as Error).message}`, 'network');
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof payload.error === 'string' ? payload.error : `http_${response.status}`;
    const description =
      (typeof payload.error_description === 'string' && payload.error_description) ||
      (typeof payload.error === 'string' && payload.error) ||
      `Sign-in failed with HTTP ${response.status}`;
    throw new EmailOAuthError(description, code);
  }
  return payload;
}

/** Read the mailbox address out of the id_token payload (display only). */
export function mailboxFromIdToken(idToken: string | undefined): string | undefined {
  const claims = decodeJwtPayload(idToken);
  if (!claims) return undefined;
  for (const key of ['preferred_username', 'upn', 'email', 'unique_name', 'name']) {
    const value = claims[key];
    if (typeof value === 'string' && value.includes('@')) return value;
  }
  return undefined;
}

/** Decode a JWT payload without verifying the signature (debug/display only). */
function decodeJwtPayload(token: string | undefined): Record<string, unknown> | null {
  if (!token) return null;
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Read the parent token payload of an access token, when it is a readable JWT. */
export function inspectAccessToken(accessToken: string | undefined): EmailTokenDiagnostics {
  const claims = decodeJwtPayload(accessToken);
  if (!claims) return { decodable: false, scopes: [] };

  const scopes = [
    ...(typeof claims.scp === 'string' ? claims.scp.split(/\s+/) : []),
    ...(Array.isArray(claims.roles)
      ? (claims.roles as unknown[]).filter((r): r is string => typeof r === 'string')
      : []),
  ].filter(Boolean);

  const username = ['preferred_username', 'upn', 'unique_name', 'email'].find((key) => typeof claims[key] === 'string');
  const exp = typeof claims.exp === 'number' ? new Date(claims.exp * 1000).toISOString() : undefined;
  const audience = typeof claims.aud === 'string' ? claims.aud : undefined;
  const tenantId = typeof claims.tid === 'string' ? claims.tid : undefined;

  return {
    decodable: true,
    ...defined('audience', audience),
    scopes,
    ...defined('tenantId', tenantId),
    ...defined('username', username ? String(claims[username]) : undefined),
    ...defined('expiresAt', exp),
  };
}

/**
 * Work out the mailbox address from whatever the token response contained.
 *
 * The `id_token` is preferred, but it is only returned when the `openid` scope is
 * requested — an access token is always present, and its `upn` /
 * `preferred_username` claims identify the same mailbox, so falling back to it
 * keeps "Signed in as …" (and the auto-filled address) working either way.
 */
export function emailFromToken(accessToken: string | undefined, idToken?: string): string | undefined {
  return mailboxFromIdToken(idToken) ?? inspectAccessToken(accessToken).username ?? undefined;
}

/** Resource each provider's access token must be issued for. */
const REQUIRED_RESOURCE: Record<EmailOAuthProviderId, { audience: string; scope: string; apiName: string }> = {
  microsoft: { audience: 'outlook.office.com', scope: 'IMAP.AccessAsUser.All', apiName: 'Office 365 Exchange Online' },
  google: { audience: 'mail.google.com', scope: 'https://mail.google.com/', apiName: 'Gmail API' },
};

export interface TokenValidation {
  ok: boolean;
  diagnostics: EmailTokenDiagnostics;
  error?: string;
}

/**
 * Check that a freshly issued token is actually usable for IMAP.
 *
 * A sign-in can succeed while the token is useless for mail — most commonly when
 * `IMAP.AccessAsUser.All` was added under **Microsoft Graph** instead of **Office
 * 365 Exchange Online**, which yields a Graph-audience token that Exchange
 * rejects with `NO AUTHENTICATE failed`. Catching it here turns a confusing sync
 * failure into an actionable message. Opaque (non-JWT) tokens are allowed
 * through, since we cannot inspect them.
 */
export function validateMailToken(accessToken: string, provider: EmailOAuthProviderId): TokenValidation {
  const diagnostics = inspectAccessToken(accessToken);
  if (!diagnostics.decodable) return { ok: true, diagnostics };

  const required = REQUIRED_RESOURCE[provider];
  if (!required) return { ok: true, diagnostics };

  if (diagnostics.audience && !diagnostics.audience.includes(required.audience)) {
    return {
      ok: false,
      diagnostics,
      error:
        `This sign-in returned a token for "${diagnostics.audience}", so the mail server refused it. ` +
        `Add the delegated permission IMAP.AccessAsUser.All (and SMTP.Send) under "${required.apiName}" in the app registration — ` +
        `adding them under Microsoft Graph issues a Graph-scoped token that IMAP cannot use — then grant consent and sign in again.`,
    };
  }

  if (diagnostics.scopes.length > 0 && !diagnostics.scopes.some((scope) => scope.includes(required.scope))) {
    return {
      ok: false,
      diagnostics,
      error:
        `The token was issued without the ${required.scope} scope, so the mail server refused it. ` +
        `Grant consent for IMAP.AccessAsUser.All under "${required.apiName}" in the app registration, then sign in again.`,
    };
  }

  return { ok: true, diagnostics };
}

/** Resource a *calendar* token must be issued for. */
const REQUIRED_CALENDAR_RESOURCE: Record<EmailOAuthProviderId, { audience: string; scope: string; apiName: string }> = {
  microsoft: { audience: 'graph.microsoft.com', scope: 'Calendars.ReadWrite', apiName: 'Microsoft Graph' },
  google: { audience: 'googleapis.com', scope: 'auth/calendar', apiName: 'Google Calendar API' },
};

/**
 * Check that a calendar-scoped token is actually usable for the calendar API.
 *
 * The mirror of {@link validateMailToken}: a sign-in can succeed while the token
 * is useless for calendars — most often because `Calendars.ReadWrite` was added
 * under the wrong API, or without admin consent, which yields a token the
 * calendar endpoint refuses. Catching it here turns a confusing sync failure into
 * an actionable message.
 */
export function validateCalendarToken(accessToken: string, provider: EmailOAuthProviderId): TokenValidation {
  const diagnostics = inspectAccessToken(accessToken);
  if (!diagnostics.decodable) return { ok: true, diagnostics };

  const required = REQUIRED_CALENDAR_RESOURCE[provider];
  if (!required) return { ok: true, diagnostics };

  if (diagnostics.audience && !diagnostics.audience.includes(required.audience)) {
    return {
      ok: false,
      diagnostics,
      error:
        `This calendar sign-in returned a token for "${diagnostics.audience}", which the calendar API refuses. ` +
        `Add the delegated permission Calendars.ReadWrite under "${required.apiName}" in the app registration, ` +
        `grant consent, then connect the calendar again.`,
    };
  }

  if (diagnostics.scopes.length > 0 && !diagnostics.scopes.some((scope) => scope.includes(required.scope))) {
    return {
      ok: false,
      diagnostics,
      error:
        `The calendar token was issued without the ${required.scope} scope, so the calendar API refused it. ` +
        `Grant consent for Calendars.ReadWrite under "${required.apiName}", then connect the calendar again.`,
    };
  }

  return { ok: true, diagnostics };
}

function tokensFromPayload(payload: Record<string, unknown>): OAuthTokens {
  const accessToken = payload.access_token;
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new EmailOAuthError('The sign-in service did not return an access token.', 'invalid_response');
  }
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : undefined;
  return {
    accessToken,
    ...defined('refreshToken', refreshToken),
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

// ── Service ──

export class EmailOAuthService {
  private sessions = new Map<string, PendingSession>();

  /** Drop abandoned/completed sessions so the map cannot grow without bound. */
  private prune(): void {
    const cutoff = Date.now() - MAX_SESSION_MS;
    for (const [id, session] of this.sessions) {
      if (session.createdAt < cutoff && (session.expiresAt < Date.now() || session.tokens)) this.sessions.delete(id);
    }
  }

  /** Begin a device-code sign-in and return the code the user must enter. */
  async startDeviceCode(input: {
    provider: EmailOAuthProviderId;
    clientId: string;
    /** Confidential clients only (`requiresClientSecret`); falls back to the environment. */
    clientSecret?: string;
    tenant?: EmailOAuthTenant;
    /** `calendar` asks for the calendar scopes instead of the mail ones. */
    purpose?: EmailOAuthPurpose;
  }): Promise<EmailOAuthDeviceCodeChallenge> {
    const config = OAUTH_PROVIDERS[input.provider];
    if (!config) throw new EmailOAuthError(`Unknown OAuth provider: ${input.provider}`, 'unsupported_provider');
    if (!config.deviceCodeSupported) {
      throw new EmailOAuthError(
        `${config.label} sign-in is not enabled yet — use an app password for now.`,
        'unsupported_provider',
      );
    }
    const clientId = (input.clientId ?? '').trim();
    if (!clientId) throw new EmailOAuthError('An application (client) ID is required to sign in.', 'missing_client_id');

    // A confidential client cannot start without its secret, and finding that out at the token
    // endpoint means the user has already typed a code. Refuse here, and say where to put it.
    const clientSecret = config.requiresClientSecret
      ? (input.clientSecret ?? '').trim() || (config.clientSecretEnv ? process.env[config.clientSecretEnv] : '') || ''
      : '';
    if (config.requiresClientSecret && !clientSecret) {
      throw new EmailOAuthError(
        config.clientSecretEnv
          ? `${config.label} also needs the application’s client secret. Paste it here, or set ${config.clientSecretEnv} on the server.`
          : `${config.label} also needs the application’s client secret.`,
        'missing_client_secret',
      );
    }

    const purpose: EmailOAuthPurpose = input.purpose === 'calendar' ? 'calendar' : 'mail';
    const tenant = input.tenant ?? config.defaultTenant;
    this.prune();

    const payload = await postForm(`${config.authority(tenant)}/devicecode`, {
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
      scope: (purpose === 'calendar' ? config.calendarScopes : config.scopes).join(' '),
    });

    const deviceCode = payload.device_code;
    const userCode = payload.user_code;
    if (typeof deviceCode !== 'string' || typeof userCode !== 'string') {
      throw new EmailOAuthError('The sign-in service returned an unexpected device-code response.', 'invalid_response');
    }

    const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 900;
    const intervalSeconds = typeof payload.interval === 'number' ? payload.interval : 5;
    const sessionId = randomUUID();

    this.sessions.set(sessionId, {
      id: sessionId,
      provider: input.provider,
      clientId,
      ...(clientSecret ? { clientSecret } : {}),
      tenant,
      purpose,
      deviceCode,
      intervalSeconds,
      createdAt: Date.now(),
      expiresAt: Date.now() + expiresIn * 1000,
    });

    return {
      sessionId,
      provider: input.provider,
      userCode,
      verificationUri:
        typeof payload.verification_uri === 'string'
          ? payload.verification_uri
          : typeof payload.verification_url === 'string'
            ? payload.verification_url
            : '',
      message: typeof payload.message === 'string' ? payload.message : `Enter the code ${userCode} to sign in.`,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      intervalSeconds,
    };
  }

  /**
   * Poll an in-flight device-code session. Tokens are captured server-side; only
   * the mailbox address is reported back to the caller.
   */
  async pollDeviceCode(sessionId: string): Promise<EmailOAuthDeviceCodePollResult> {
    const session = this.sessions.get(sessionId);
    if (!session) return { status: 'expired', error: 'This sign-in session is no longer active.' };
    if (session.tokens) {
      return {
        status: 'complete',
        account: { email: session.email ?? '', expiresAt: session.tokens.expiresAt },
        ...defined('diagnostics', session.diagnostics),
      };
    }
    if (session.expiresAt < Date.now()) {
      this.sessions.delete(sessionId);
      return { status: 'expired', error: 'The sign-in code expired before it was used.' };
    }

    const config = OAUTH_PROVIDERS[session.provider];
    try {
      const payload = await postForm(`${config.authority(session.tenant)}/token`, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: session.clientId,
        ...(session.clientSecret ? { client_secret: session.clientSecret } : {}),
        device_code: session.deviceCode,
      });
      const tokens = tokensFromPayload(payload);
      const validation =
        session.purpose === 'calendar'
          ? validateCalendarToken(tokens.accessToken, session.provider)
          : validateMailToken(tokens.accessToken, session.provider);
      session.diagnostics = validation.diagnostics;

      if (!validation.ok) {
        // The device code is already spent, so the user has to start over after
        // fixing the app registration — but now they know exactly what to fix.
        this.sessions.delete(sessionId);
        return {
          status: 'error',
          ...defined('error', validation.error),
          diagnostics: validation.diagnostics,
        };
      }

      session.tokens = tokens;
      session.email =
        emailFromToken(tokens.accessToken, typeof payload.id_token === 'string' ? payload.id_token : undefined) ?? '';
      return {
        status: 'complete',
        account: { email: session.email, expiresAt: session.tokens.expiresAt },
        diagnostics: validation.diagnostics,
      };
    } catch (error) {
      const code = error instanceof EmailOAuthError ? error.code : 'error';
      if (code === 'authorization_pending') return { status: 'pending' };
      if (code === 'slow_down') return { status: 'slow_down' };
      if (code === 'expired_token') {
        this.sessions.delete(sessionId);
        return { status: 'expired', error: 'The sign-in code expired before it was used.' };
      }
      if (code === 'access_denied') {
        this.sessions.delete(sessionId);
        return { status: 'denied', error: 'Sign-in was canceled.' };
      }
      return { status: 'error', error: (error as Error).message };
    }
  }

  /**
   * Attach a completed sign-in to an account config. Called for both "Test
   * connection" and save, so it must not consume the session — `releaseSession`
   * clears it once the account is persisted.
   */
  applySession(sessionId: string | undefined, account: EmailAccountConfig): EmailAccountConfig {
    if (!sessionId) return account;
    const session = this.sessions.get(sessionId);
    if (!session?.tokens) return account;
    // A calendar consent carries Graph scopes; writing those into the mail fields
    // would break IMAP with a token Exchange refuses.
    if (session.purpose !== 'mail') return account;

    const next: EmailAccountConfig = {
      ...account,
      authMethod: 'oauth2',
      oauthProvider: session.provider,
      oauthClientId: session.clientId,
      oauthTenant: session.tenant,
      oauthScopes: OAUTH_PROVIDERS[session.provider].scopes,
      ...defined('oauthAudience', session.diagnostics?.audience),
      oauthAccessToken: session.tokens.accessToken,
      ...defined('oauthRefreshToken', session.tokens.refreshToken),
      oauthTokenExpiry: session.tokens.expiresAt,
      status: 'connected',
    };
    // Modern Auth replaces password auth entirely, and a signed-in account has no
    // error to show: drop those keys rather than leaving them `undefined`, which
    // `exactOptionalPropertyTypes` treats as a different thing.
    delete next.imapPassword;
    delete next.smtpPassword;
    delete next.lastError;
    return next;
  }

  /** Forget an in-flight sign-in (after a successful save, or on cancel). */
  releaseSession(sessionId: string | undefined): boolean {
    return sessionId ? this.sessions.delete(sessionId) : false;
  }

  /** True when the session finished signing in and can still be attached. */
  hasCompletedSession(sessionId: string | undefined): boolean {
    return Boolean(sessionId && this.sessions.get(sessionId)?.tokens);
  }

  /**
   * Exchange a refresh token when the access token is missing, expired or about
   * to expire, so IMAP/SMTP never fail mid-sync because of a stale token.
   */
  async ensureFreshToken(account: EmailAccountConfig): Promise<{ account: EmailAccountConfig; refreshed: boolean }> {
    const provider = account.oauthProvider;
    const usesOAuth = account.authMethod === 'oauth2' || Boolean(provider && account.oauthRefreshToken);
    if (!usesOAuth || !provider || !account.oauthRefreshToken || !account.oauthClientId) {
      return { account, refreshed: false };
    }

    const current = account.oauthAccessToken ? validateMailToken(account.oauthAccessToken, provider) : null;
    const usable = current?.ok !== false && Boolean(account.oauthAccessToken);
    const expiry = account.oauthTokenExpiry ? Date.parse(account.oauthTokenExpiry) : 0;
    const expiringSoon = expiry - Date.now() <= REFRESH_MARGIN_MS;

    // Refresh when the token is missing, lapsing, or unusable (e.g. issued for
    // the wrong resource before the app registration was fixed) — that last case
    // lets a corrected permission set take effect without signing in again.
    if (usable && !expiringSoon) return { account, refreshed: false };

    const config = OAUTH_PROVIDERS[provider];
    const tenant = account.oauthTenant ?? config.defaultTenant;
    let payload: Record<string, unknown>;
    try {
      payload = await postForm(`${config.authority(tenant)}/token`, {
        grant_type: 'refresh_token',
        client_id: account.oauthClientId,
        refresh_token: account.oauthRefreshToken,
        scope: (account.oauthScopes ?? config.scopes).join(' '),
      });
    } catch (error) {
      const info = normalizeOAuthFailure(error);
      return {
        account: { ...account, status: 'needs_auth', lastError: info },
        refreshed: false,
      };
    }

    const tokens = tokensFromPayload(payload);
    const validation = validateMailToken(tokens.accessToken, provider);
    if (!validation.ok) {
      return {
        account: applyPatch(account, { status: 'needs_auth', lastError: validation.error }),
        refreshed: false,
      };
    }

    const connected: EmailAccountConfig = {
      ...account,
      oauthAccessToken: tokens.accessToken,
      ...defined('oauthRefreshToken', tokens.refreshToken ?? account.oauthRefreshToken),
      oauthTokenExpiry: tokens.expiresAt,
      ...defined('oauthAudience', validation.diagnostics.audience),
      status: 'connected',
    };
    // A connected account has nothing to report: drop the key rather than leaving
    // `lastError: undefined` behind — `exactOptionalPropertyTypes` treats the two
    // as different, and only the absent form means "no error".
    delete connected.lastError;
    return { account: connected, refreshed: true };
  }

  /**
   * Attach a completed *calendar* sign-in to an account config.
   *
   * Kept separate from {@link applySession} because the tokens go to different
   * fields: the mail token is Exchange-scoped and the calendar token is
   * Graph-scoped, and neither can be used in the other's place.
   */
  applyCalendarSession(sessionId: string | undefined, account: EmailAccountConfig): EmailAccountConfig {
    if (!sessionId) return account;
    const session = this.sessions.get(sessionId);
    if (!session?.tokens || session.purpose !== 'calendar') return account;

    return {
      ...account,
      calendarOAuthProvider: session.provider,
      calendarOAuthClientId: session.clientId,
      calendarOAuthTenant: session.tenant,
      calendarOAuthScopes: OAUTH_PROVIDERS[session.provider].calendarScopes,
      ...defined('calendarOAuthAudience', session.diagnostics?.audience),
      calendarOAuthAccessToken: session.tokens.accessToken,
      ...defined('calendarOAuthRefreshToken', session.tokens.refreshToken),
      calendarOAuthTokenExpiry: session.tokens.expiresAt,
    };
  }

  /**
   * Exchange the calendar refresh token when its access token is missing or
   * about to lapse, so a sync never fails on a stale token.
   *
   * A rejected refresh leaves the stored token alone and reports `refreshed:
   * false`; the provider call then fails and the account's sync state carries the
   * reason, which is more useful than a silently skipped sync.
   */
  async ensureFreshCalendarToken(
    account: EmailAccountConfig,
  ): Promise<{ account: EmailAccountConfig; refreshed: boolean }> {
    const provider = account.calendarOAuthProvider;
    if (!provider || !account.calendarOAuthRefreshToken || !account.calendarOAuthClientId) {
      return { account, refreshed: false };
    }

    const current = account.calendarOAuthAccessToken
      ? validateCalendarToken(account.calendarOAuthAccessToken, provider)
      : null;
    const usable = current?.ok !== false && Boolean(account.calendarOAuthAccessToken);
    const expiry = account.calendarOAuthTokenExpiry ? Date.parse(account.calendarOAuthTokenExpiry) : 0;
    if (usable && expiry - Date.now() > REFRESH_MARGIN_MS) return { account, refreshed: false };

    const config = OAUTH_PROVIDERS[provider];
    const tenant = account.calendarOAuthTenant ?? config.defaultTenant;
    try {
      const payload = await postForm(`${config.authority(tenant)}/token`, {
        grant_type: 'refresh_token',
        client_id: account.calendarOAuthClientId,
        refresh_token: account.calendarOAuthRefreshToken,
        scope: (account.calendarOAuthScopes ?? config.calendarScopes).join(' '),
      });
      const tokens = tokensFromPayload(payload);
      const validation = validateCalendarToken(tokens.accessToken, provider);
      if (!validation.ok) return { account, refreshed: false };
      return {
        account: {
          ...account,
          calendarOAuthAccessToken: tokens.accessToken,
          ...defined('calendarOAuthRefreshToken', tokens.refreshToken ?? account.calendarOAuthRefreshToken),
          calendarOAuthTokenExpiry: tokens.expiresAt,
          ...defined('calendarOAuthAudience', validation.diagnostics.audience),
        },
        refreshed: true,
      };
    } catch {
      return { account, refreshed: false };
    }
  }

  /** Test-only: forget every in-flight session. */
  reset(): void {
    this.sessions.clear();
  }
}

/** Map a refresh failure onto user-facing guidance for the account row. */
export function normalizeOAuthFailure(error: unknown): string {
  const code = error instanceof EmailOAuthError ? error.code : 'error';
  if (code === 'invalid_grant') {
    return 'The saved sign-in is no longer valid. Connect the account again with "Sign in with Microsoft".';
  }
  if (code === 'network') return 'Could not reach the sign-in service. Check your network connection.';
  return (error as Error).message;
}

export const emailOAuthService = new EmailOAuthService();
