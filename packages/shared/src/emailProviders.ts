// ============================================
// Email provider identities & auth policy
// ============================================
//
// Shared by the server (IMAP/SMTP connection setup, provider error mapping) and
// the web UI (account modal guidance, account list filtering) so the supported
// provider set and its authentication requirements can never drift apart.

/** Providers that are synced over IMAP/SMTP by the email services. */
export const EMAIL_PROVIDERS = ['email', 'gmail', 'apple-mail', 'outlook', 'yahoo', 'icloud'] as const;
export type EmailProviderId = (typeof EMAIL_PROVIDERS)[number];

/** Social/chat inbox providers (not yet wired to a sync backend). */
export const SOCIAL_INBOX_PROVIDERS = ['reddit', 'x', 'youtube', 'slack', 'discord', 'telegram'] as const;
export type SocialInboxProviderId = (typeof SOCIAL_INBOX_PROVIDERS)[number];

export type InboxProvider = EmailProviderId | SocialInboxProviderId;

/** True for providers the IMAP/SMTP email services can connect to. */
export function isEmailProvider(provider: string | null | undefined): provider is EmailProviderId {
  return !!provider && (EMAIL_PROVIDERS as readonly string[]).includes(provider);
}

// ── Modern Auth (OAuth2) providers ──

/**
 * OAuth2 providers that can sign a mailbox in. Declared here (rather than in
 * `types/inbox.ts`) because the provider policy below needs the ids and
 * `types/inbox.ts` already imports from this module.
 */
export const EMAIL_OAUTH_PROVIDER_IDS = ['microsoft', 'google'] as const;
export type EmailOAuthProviderId = (typeof EMAIL_OAUTH_PROVIDER_IDS)[number];

/** Display name of an OAuth provider, e.g. `Sign in with Microsoft`. */
export const EMAIL_OAUTH_PROVIDER_LABELS: Record<EmailOAuthProviderId, string> = {
  microsoft: 'Microsoft',
  google: 'Google',
};

/**
 * Whether the device-code (Modern Auth) sign-in is implemented for an OAuth
 * provider **in this build**. The account modal and the server both read this,
 * so enabling a provider is a one-line change here instead of two places
 * drifting apart (`OAUTH_PROVIDERS` in the server imports it).
 *
 * Google's device flow is a **TV / limited-input** client: it needs a client id *and*
 * a client secret, where Microsoft's needs only the id. `EMAIL_OAUTH_REQUIRES_CLIENT_SECRET`
 * says which is which, so the modal asks for the field only when it matters and the server
 * refuses a sign-in it cannot complete instead of failing mid-poll.
 */
export const EMAIL_OAUTH_DEVICE_CODE_SUPPORT: Record<EmailOAuthProviderId, boolean> = {
  microsoft: true,
  google: true,
};

/**
 * Providers whose device flow needs a client **secret** as well as an id.
 *
 * Google's limited-input flow is confidential-client only; Microsoft's public client is not.
 */
export const EMAIL_OAUTH_REQUIRES_CLIENT_SECRET: Record<EmailOAuthProviderId, boolean> = {
  microsoft: false,
  google: true,
};

/** Sign-in methods the account modal can actually offer (the two storage values). */
export type EmailSignInMethod = 'oauth2' | 'password';

/**
 * One selectable sign-in method for a provider. The modal renders the method
 * toggle only when a provider has more than one of these.
 */
export interface EmailSignInOption {
  /** Value stored as the account's `authMethod`. */
  method: EmailSignInMethod;
  /** Label for the segmented toggle / sign-in button. */
  label: string;
  /** OAuth provider backing the device-code sign-in (`oauth2` only). */
  oauthProvider?: EmailOAuthProviderId;
  /** One-line explanation shown under the control. */
  note: string;
}

export interface EmailAuthGuidance {
  label: string;
  /** Modern Auth (OAuth2 / SASL XOAUTH2) is the only path the provider accepts. */
  requiresOAuth: boolean;
  /** App passwords are still accepted (usually requires 2-step verification). */
  supportsAppPassword: boolean;
  /**
   * OAuth provider that can sign this mailbox in, or `null` when the provider
   * has no OAuth path at all (yahoo, icloud, generic IMAP).
   */
  oauthProvider: EmailOAuthProviderId | null;
  /** Label the password flow carries for this provider (`App password` vs `Password`). */
  passwordLabel: string;
  summary: string;
  helpUrl?: string;
}

/** Per-provider authentication reality, shown in the account modal and errors. */
export const EMAIL_AUTH_GUIDANCE: Record<EmailProviderId, EmailAuthGuidance> = {
  outlook: {
    label: 'Outlook / Microsoft 365',
    requiresOAuth: true,
    supportsAppPassword: false,
    oauthProvider: 'microsoft',
    passwordLabel: 'App password',
    summary:
      'Microsoft retired basic authentication for IMAP and SMTP. Connect with "Sign in with Microsoft" (OAuth2) — a mailbox password or app password will be refused with "AUTHENTICATE failed".',
    helpUrl:
      'https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth',
  },
  gmail: {
    label: 'Gmail / Google Workspace',
    requiresOAuth: false,
    supportsAppPassword: true,
    oauthProvider: 'google',
    passwordLabel: 'App password',
    summary:
      'Google rejects your normal account password for IMAP/SMTP. Turn on 2-Step Verification, create an app password and use it here.',
    helpUrl: 'https://support.google.com/accounts/answer/185833',
  },
  yahoo: {
    label: 'Yahoo Mail',
    requiresOAuth: false,
    supportsAppPassword: true,
    oauthProvider: null,
    passwordLabel: 'App password',
    summary: 'Yahoo requires an app password generated under Account Security.',
    helpUrl: 'https://help.yahoo.com/kb/generate-manage-third-party-manual-password-sln15241.html',
  },
  icloud: {
    label: 'iCloud Mail',
    requiresOAuth: false,
    supportsAppPassword: true,
    oauthProvider: null,
    passwordLabel: 'App password',
    summary: 'Apple requires an app-specific password for IMAP/SMTP access.',
    helpUrl: 'https://support.apple.com/en-us/102654',
  },
  'apple-mail': {
    label: 'Apple Mail',
    requiresOAuth: false,
    supportsAppPassword: true,
    oauthProvider: null,
    passwordLabel: 'App password',
    summary: 'Apple requires an app-specific password for IMAP/SMTP access.',
    helpUrl: 'https://support.apple.com/en-us/102654',
  },
  email: {
    label: 'Generic IMAP/SMTP',
    requiresOAuth: false,
    supportsAppPassword: true,
    oauthProvider: null,
    passwordLabel: 'Password',
    summary:
      'Use the mailbox password (or an app password if your provider requires one). Server-side STARTTLS usually runs on port 143, implicit SSL on port 993.',
  },
};

/** Guidance for a provider id, falling back to the generic IMAP entry. */
export function emailAuthGuidance(provider: string | null | undefined): EmailAuthGuidance {
  return isEmailProvider(provider) ? EMAIL_AUTH_GUIDANCE[provider] : EMAIL_AUTH_GUIDANCE.email;
}

// ── Sign-in method availability ──
//
// The account modal used to render a fixed "OAuth vs App password" toggle for
// every provider, which offered a Microsoft sign-in on Gmail and an OAuth path
// on a plain IMAP account. This is the single rule both the modal and the
// server now read: a method exists only when the provider can actually use it.

/**
 * Sign-in methods available for a provider in this build, in display order.
 *
 * - `outlook` → OAuth2 only (Microsoft retired passwords).
 * - `gmail` → app password today; the OAuth2 option appears automatically once
 *   `EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google` is enabled.
 * - `yahoo` / `icloud` / `apple-mail` → app password only.
 * - `email` (classic IMAP, no quick setup) → password only, never OAuth.
 */
export function emailSignInOptions(provider: string | null | undefined): EmailSignInOption[] {
  const guidance = emailAuthGuidance(provider);
  const options: EmailSignInOption[] = [];
  const oauthProvider = guidance.oauthProvider;

  // A provider that requires OAuth keeps its option even if the build flag were
  // unset, so the modal can still explain the situation instead of offering a
  // password the provider will always refuse.
  if (oauthProvider && (guidance.requiresOAuth || EMAIL_OAUTH_DEVICE_CODE_SUPPORT[oauthProvider])) {
    options.push({
      method: 'oauth2',
      label: `Sign in with ${EMAIL_OAUTH_PROVIDER_LABELS[oauthProvider]}`,
      oauthProvider,
      note: guidance.requiresOAuth
        ? `${guidance.label} retired password authentication, so the token sign-in is the only supported method.`
        : 'The mailbox is reached with a short-lived token instead of a stored password.',
    });
  }

  if (guidance.supportsAppPassword) {
    options.push({
      method: 'password',
      label: guidance.passwordLabel,
      note:
        guidance.passwordLabel === 'App password'
          ? 'Stored with the account — create this with your provider, not your account password.'
          : 'Stored with the account.',
    });
  }

  // Never hand the UI an empty method list, whatever the policy says.
  if (options.length === 0) {
    options.push({ method: 'password', label: guidance.passwordLabel, note: 'Stored with the account.' });
  }

  return options;
}

/** The method a provider's form should start on (its first available option). */
export function defaultEmailSignInMethod(provider: string | null | undefined): EmailSignInMethod {
  const options = emailSignInOptions(provider);
  // A provider that retired passwords has exactly one option, and it is OAuth. Where both exist
  // — Gmail now that its device flow shipped — the **app password** stays the default: it needs
  // no Google Cloud project, and pushing every Gmail user through a client-id form to connect a
  // mailbox would be a worse first run, not a better one.
  return (options.find((option) => option.method === 'password') ?? options[0])?.method ?? 'password';
}

/** True when the provider has an OAuth (device-code) sign-in path in this build. */
export function hasOAuthSignIn(provider: string | null | undefined): boolean {
  return emailSignInOptions(provider).some((option) => option.method === 'oauth2');
}

/**
 * OAuth provider an account on this email provider must sign in with.
 * `null` when the provider has no OAuth path, so callers can never store an
 * `authMethod: 'oauth2'` account without a matching `oauthProvider`.
 */
export function oauthProviderForEmailProvider(provider: string | null | undefined): EmailOAuthProviderId | null {
  return emailSignInOptions(provider).find((option) => option.method === 'oauth2')?.oauthProvider ?? null;
}

// ── Calendar sync ─────────────────────────────────────────────────────────────

/**
 * How each mail provider's calendar is reached.
 *
 * **CalDAV** covers every provider that accepts an app password for mail —
 * iCloud, Yahoo, a generic IMAP server and Gmail — because it authenticates with
 * the same credentials the account already stores.
 *
 * **Microsoft Graph** is the only path for Outlook/M365: Microsoft has no CalDAV
 * endpoint, and the mail token cannot be reused because AAD issues a token per
 * resource (an `outlook.office.com` token is refused by Graph). That is why a
 * Microsoft account needs a second, calendar-scoped sign-in.
 */
export const CALENDAR_SYNC_MECHANISMS: Record<EmailProviderId, 'caldav' | 'graph' | 'google'> = {
  outlook: 'graph',
  // Google publishes a CalDAV endpoint, but it refuses a password: the only path this build
  // can take is the Calendar REST API with the OAuth token from the calendar sign-in.
  gmail: 'google',
  yahoo: 'caldav',
  icloud: 'caldav',
  'apple-mail': 'caldav',
  email: 'caldav',
};

/** The mechanism that reaches this provider's calendar. */
export function calendarSyncMechanism(provider: string | null | undefined): 'caldav' | 'graph' | 'google' | null {
  return isEmailProvider(provider) ? CALENDAR_SYNC_MECHANISMS[provider] : null;
}

/**
 * Public CalDAV endpoints, where a provider publishes one.
 *
 * `null` means there is no endpoint this build can use: a **generic IMAP** server
 * has no well-known address (the account supplies one), and **Google** does not
 * accept a password for CalDAV — its calendar is reached through the Calendar REST
 * API instead (`calendarSyncMechanism('gmail') === 'google'`). Both are reported as
 * "needs a calendar URL" rather than guessed at.
 */
export const CALDAV_SERVERS: Record<EmailProviderId, string | null> = {
  outlook: null,
  icloud: 'https://caldav.icloud.com',
  'apple-mail': 'https://caldav.icloud.com',
  yahoo: 'https://caldav.calendar.yahoo.com',
  gmail: null,
  email: null,
};

/** The published CalDAV endpoint for a provider, when it has one. */
export function caldavBaseUrlFor(provider: string | null | undefined): string | null {
  return isEmailProvider(provider) ? CALDAV_SERVERS[provider] : null;
}
