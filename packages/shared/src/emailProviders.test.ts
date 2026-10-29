import { describe, expect, it } from 'vitest';
import {
  EMAIL_AUTH_GUIDANCE,
  EMAIL_OAUTH_DEVICE_CODE_SUPPORT,
  EMAIL_OAUTH_REQUIRES_CLIENT_SECRET,
  EMAIL_PROVIDERS,
  calendarSyncMechanism,
  defaultEmailSignInMethod,
  emailAuthGuidance,
  emailSignInOptions,
  hasOAuthSignIn,
  isEmailProvider,
  oauthProviderForEmailProvider,
} from './emailProviders';

/**
 * The account modal renders its sign-in controls straight from
 * `emailSignInOptions`, so these are the rules that decide whether the user
 * sees a Microsoft button on their Gmail account (they must not) or an OAuth
 * option on a classic IMAP account (they must not either).
 */
describe('emailSignInOptions', () => {
  it('offers OAuth only for Outlook, which retired password authentication', () => {
    const options = emailSignInOptions('outlook');

    expect(options.map((option) => option.method)).toEqual(['oauth2']);
    expect(options[0]).toMatchObject({ label: 'Sign in with Microsoft', oauthProvider: 'microsoft' });
    expect(options.some((option) => option.method === 'password')).toBe(false);
  });

  it('keeps Gmail on the app-password flow while Google device-code sign-in is disabled', () => {
    const methods = emailSignInOptions('gmail').map((option) => option.method);

    if (EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google) {
      // Flipping the flag is the whole switch: the toggle then appears on its own.
      expect(methods).toEqual(['oauth2', 'password']);
      return;
    }

    expect(methods).toEqual(['password']);
    expect(emailSignInOptions('gmail')[0]?.label).toBe('App password');
  });

  it('offers app passwords, and never OAuth, for yahoo, icloud and apple mail', () => {
    for (const provider of ['yahoo', 'icloud', 'apple-mail'] as const) {
      const options = emailSignInOptions(provider);

      expect(options.map((option) => option.method)).toEqual(['password']);
      expect(options[0]?.label).toBe('App password');
      expect(hasOAuthSignIn(provider)).toBe(false);
    }
  });

  it('never offers OAuth on a classic IMAP account', () => {
    const options = emailSignInOptions('email');

    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({ method: 'password', label: 'Password' });
    expect(options.some((option) => option.method === 'oauth2')).toBe(false);
    expect(hasOAuthSignIn('email')).toBe(false);
  });

  it('falls back to the generic IMAP policy for unknown or missing providers', () => {
    expect(emailSignInOptions(undefined)).toEqual(emailSignInOptions('email'));
    expect(emailSignInOptions(null)).toEqual(emailSignInOptions('email'));
    expect(emailSignInOptions('some-future-provider')).toEqual(emailSignInOptions('email'));
  });

  it('gives every provider exactly one method unless it supports both', () => {
    for (const provider of EMAIL_PROVIDERS) {
      const methods = emailSignInOptions(provider).map((option) => option.method);
      const supportsBoth = hasOAuthSignIn(provider) && EMAIL_AUTH_GUIDANCE[provider].supportsAppPassword;

      if (supportsBoth) expect(methods).toEqual(['oauth2', 'password']);
      else expect(methods).toHaveLength(1);
    }
  });

  it('never hands the modal an empty method list', () => {
    for (const provider of [...EMAIL_PROVIDERS, 'unknown']) {
      expect(emailSignInOptions(provider).length).toBeGreaterThan(0);
    }
  });
});

describe('sign-in helpers', () => {
  it('maps an email provider to the OAuth provider it can sign in with', () => {
    expect(oauthProviderForEmailProvider('outlook')).toBe('microsoft');
    // Gmail has an OAuth path now that Google's device flow shipped; the app password stays an
    // option, which is why the *default* method still is one (see below).
    expect(oauthProviderForEmailProvider('gmail')).toBe('google');
    expect(oauthProviderForEmailProvider('yahoo')).toBeNull();
    expect(oauthProviderForEmailProvider('email')).toBeNull();
    expect(oauthProviderForEmailProvider('unknown')).toBeNull();
  });

  it('picks the first available method as the provider default', () => {
    expect(defaultEmailSignInMethod('outlook')).toBe('oauth2');
    expect(defaultEmailSignInMethod('gmail')).toBe('password');
    expect(defaultEmailSignInMethod('yahoo')).toBe('password');
    expect(defaultEmailSignInMethod('email')).toBe('password');
    expect(defaultEmailSignInMethod(undefined)).toBe('password');
  });
});

describe('guidance invariants', () => {
  it('declares a usable password label for every provider', () => {
    for (const provider of EMAIL_PROVIDERS) {
      const guidance = EMAIL_AUTH_GUIDANCE[provider];

      expect(guidance.passwordLabel.length).toBeGreaterThan(0);
      // A provider that retired passwords must have an OAuth path to replace them.
      if (guidance.requiresOAuth) expect(guidance.oauthProvider).not.toBeNull();
    }
  });

  it('keeps isEmailProvider strict about the supported set', () => {
    expect(isEmailProvider('gmail')).toBe(true);
    expect(isEmailProvider('reddit')).toBe(false);
    expect(isEmailProvider(undefined)).toBe(false);
    expect(emailAuthGuidance('reddit').label).toBe('Generic IMAP/SMTP');
  });
});

describe('calendar mechanism', () => {
  it('routes Gmail to the Calendar API, not CalDAV', () => {
    // Google publishes a CalDAV endpoint but refuses a password, so the OAuth-backed REST API is
    // the only path this build can take.
    expect(calendarSyncMechanism('gmail')).toBe('google');
    expect(calendarSyncMechanism('outlook')).toBe('graph');
    expect(calendarSyncMechanism('icloud')).toBe('caldav');
    expect(calendarSyncMechanism('not-a-provider')).toBeNull();
  });
});

describe('device-code prerequisites', () => {
  it('marks exactly the confidential clients', () => {
    expect(EMAIL_OAUTH_DEVICE_CODE_SUPPORT.google).toBe(true);
    expect(EMAIL_OAUTH_REQUIRES_CLIENT_SECRET).toEqual({ microsoft: false, google: true });
  });

  it('keeps the app password as the default where both flows exist', () => {
    // Gmail now has two flows; the cheaper one (no Google Cloud project) is the default so a first
    // run does not start with a client-id form. Outlook retired passwords, so OAuth is its only.
    expect(emailSignInOptions('gmail').map((option) => option.method)).toEqual(['oauth2', 'password']);
    expect(defaultEmailSignInMethod('gmail')).toBe('password');
    expect(defaultEmailSignInMethod('outlook')).toBe('oauth2');
  });
});
