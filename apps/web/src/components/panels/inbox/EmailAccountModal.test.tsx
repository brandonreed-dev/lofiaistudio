import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmailAccountModal } from './EmailAccountModal';
import { EMAIL_AUTH_GUIDANCE } from '@lofiaistudio/shared';
import type { EmailAccountConfig, EmailConnectionTestResult } from '@lofiaistudio/shared';
import { axeViolations, describeViolations } from '@/test/axe';

/**
 * Harness for the account modal.
 *
 * Coverage for the two regressions this modal has had:
 *
 * 1. The Outlook "Test Connection" bug — the modal goes through the store action
 *    (no raw `fetch`), renders which protocol failed, and surfaces the
 *    provider-aware hint instead of the bare IMAP error string.
 * 2. The sign-in method leak — every provider used to render an
 *    "OAuth vs App password" toggle labelled "Sign in with Microsoft", so Gmail,
 *    Yahoo, iCloud and classic IMAP all offered a Microsoft flow. The method is
 *    now derived from the provider, and the toggle only exists when a provider
 *    has more than one method.
 */
const h = vi.hoisted(() => {
  const outlookFailure: unknown = {
    success: false,
    imap: { success: false, error: 'AUTHENTICATE failed. Provided authentication mechanism is not supported.' },
    smtp: null,
    hint: 'Microsoft retired basic authentication for IMAP and SMTP.',
  };
  const challenge = {
    sessionId: 'session-1',
    provider: 'microsoft',
    userCode: 'CODE-1234',
    verificationUri: 'https://microsoft.com/devicelogin',
    message: 'Enter the code CODE-1234',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
    intervalSeconds: 1,
  };
  return {
    testEmailConnection: vi.fn(async () => outlookFailure),
    startEmailSignIn: vi.fn(async () => challenge),
    pollEmailSignIn: vi.fn(async () => ({ status: 'complete', account: { email: 'brandon@contoso.com' } })),
    cancelEmailSignIn: vi.fn(async () => {}),
    onSave: vi.fn(),
    onClose: vi.fn(),
  };
});

vi.mock('@/stores/inboxStore', () => {
  const state = {
    testEmailConnection: h.testEmailConnection,
    startEmailSignIn: h.startEmailSignIn,
    pollEmailSignIn: h.pollEmailSignIn,
    cancelEmailSignIn: h.cancelEmailSignIn,
  };
  return {
    useInboxStore: Object.assign(
      (selector?: (store: typeof state) => unknown) => (selector ? selector(state) : state),
      { getState: () => state },
    ),
  };
});

const renderModal = () => render(<EmailAccountModal isOpen onClose={h.onClose} onSave={h.onSave} />);

/** The same form, opened on an account that already exists. */
const outlookAccount = (overrides: Partial<EmailAccountConfig> = {}): EmailAccountConfig => ({
  id: 'acc-1',
  provider: 'outlook',
  label: 'Work Mail',
  email: 'brandon@contoso.com',
  imapHost: 'outlook.office365.com',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: 'brandon@contoso.com',
  smtpHost: 'smtp.office365.com',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: 'brandon@contoso.com',
  authMethod: 'oauth2',
  oauthProvider: 'microsoft',
  oauthClientId: 'client-1',
  oauthRefreshToken: 'refresh-1',
  status: 'connected',
  createdAt: '2024-01-15T12:00:00.000Z',
  updatedAt: '2024-01-15T12:00:00.000Z',
  ...overrides,
});

const renderEditModal = (overrides: Partial<EmailAccountConfig> = {}) =>
  render(<EmailAccountModal isOpen initialConfig={outlookAccount(overrides)} onClose={h.onClose} onSave={h.onSave} />);

const imapHostInput = () => screen.getByPlaceholderText('imap.example.com') as HTMLInputElement;
const emailInput = () => screen.getByPlaceholderText('you@example.com') as HTMLInputElement;
const smtpHostInput = () => screen.getByPlaceholderText('smtp.example.com') as HTMLInputElement;
const testButton = () => screen.getByText('Test Connection').closest('button') as HTMLButtonElement;
const saveButton = () => screen.getByText('Save Account').closest('button') as HTMLButtonElement;
/**
 * Outlook presets default to Modern Auth (Microsoft retired passwords), so these
 * cases exercise the app-password path on Gmail, which still supports it.
 */
const selectGmailPreset = () => fireEvent.click(screen.getByText('gmail'));

beforeEach(() => {
  vi.clearAllMocks();
  h.testEmailConnection.mockResolvedValue({
    success: false,
    imap: { success: false, error: 'AUTHENTICATE failed. Provided authentication mechanism is not supported.' },
    smtp: null,
    hint: 'Microsoft retired basic authentication for IMAP and SMTP.',
  } as EmailConnectionTestResult);
});

describe('EmailAccountModal quick setup', () => {
  it('offers presets that fill in the provider servers', () => {
    renderModal();

    for (const preset of ['gmail', 'outlook', 'yahoo', 'icloud']) {
      expect(screen.getByText(preset)).toBeTruthy();
    }

    fireEvent.click(screen.getByText('outlook'));

    expect(imapHostInput().value).toBe('outlook.office365.com');

    fireEvent.click(screen.getByText('SMTP (Send)'));
    expect(smtpHostInput().value).toBe('smtp.office365.com');
  });

  it('shows the provider Modern Auth guidance', () => {
    renderModal();

    fireEvent.click(screen.getByText('outlook'));

    expect(screen.getByText(new RegExp(EMAIL_AUTH_GUIDANCE.outlook.summary.slice(0, 40)))).toBeTruthy();
  });
});

describe('Test Connection', () => {
  it('routes through the store action instead of raw fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderModal();

    selectGmailPreset();
    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    fireEvent.click(testButton());

    await waitFor(() => expect(h.testEmailConnection).toHaveBeenCalled());

    const payload = h.testEmailConnection.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.provider).toBe('gmail');
    expect(payload.imapHost).toBe('imap.gmail.com');
    expect(payload.authMethod).toBe('password');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('renders the provider hint plus the failing protocol details', async () => {
    h.testEmailConnection.mockResolvedValue({
      success: false,
      imap: { success: false, error: 'LOGIN failed. Invalid credentials.' },
      smtp: null,
      hint: 'Google rejects your normal account password for IMAP/SMTP — use an app password.',
    } as EmailConnectionTestResult);
    renderModal();

    selectGmailPreset();
    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    fireEvent.click(testButton());

    expect(await screen.findByText(/Google rejects your normal account password/)).toBeTruthy();
    expect(screen.getByText(/Invalid credentials/)).toBeTruthy();
    expect(screen.getByText(/✕ IMAP/)).toBeTruthy();
  });

  it('reports both protocols when SMTP is configured', async () => {
    h.testEmailConnection.mockResolvedValue({
      success: false,
      imap: { success: true, folders: ['INBOX', 'Sent'] },
      smtp: { success: false, error: '535 5.7.139 SmtpClientAuthentication is disabled' },
      hint: 'SMTP AUTH is disabled for this mailbox.',
    } as EmailConnectionTestResult);
    renderModal();

    selectGmailPreset();
    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    fireEvent.click(testButton());

    expect(await screen.findByText('SMTP AUTH is disabled for this mailbox.')).toBeTruthy();
    expect(screen.getByText(/✓ IMAP — 2 folders found/)).toBeTruthy();
    expect(screen.getByText(/SmtpClientAuthentication is disabled/)).toBeTruthy();
  });

  it('keeps Test Connection disabled until the server and address are known', () => {
    renderModal();

    expect(testButton().disabled).toBe(true);

    selectGmailPreset();
    expect(testButton().disabled).toBe(true);

    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    expect(testButton().disabled).toBe(false);
    expect(screen.queryByTestId('blocked-reason')).toBeNull();
  });
});

describe('saving an account', () => {
  it('stays disabled until the IMAP, email and SMTP fields are filled', () => {
    renderModal();

    expect(saveButton().disabled).toBe(true);

    fireEvent.click(screen.getByText('gmail'));
    expect(saveButton().disabled).toBe(true);

    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    expect(saveButton().disabled).toBe(false);
  });

  it('passes a password account back to the panel', () => {
    renderModal();

    fireEvent.click(screen.getByText('gmail'));
    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    fireEvent.click(saveButton());

    expect(h.onSave).toHaveBeenCalledTimes(1);
    expect(h.onSave.mock.calls[0]?.[0]).toMatchObject({
      provider: 'gmail',
      email: 'brandon@gmail.com',
      imapHost: 'imap.gmail.com',
      smtpHost: 'smtp.gmail.com',
      authMethod: 'password',
    });
    expect(h.onSave.mock.calls[0]?.[1]).toBeUndefined();
    expect(h.onClose).toHaveBeenCalled();
  });
});

describe('Modern Auth (Microsoft) sign-in', () => {
  const signInButton = () => screen.getByTestId('oauth-sign-in') as HTMLButtonElement;
  const clientIdInput = () => screen.getByTestId('oauth-client-id') as HTMLInputElement;

  beforeEach(() => {
    vi.useFakeTimers();
    h.startEmailSignIn.mockResolvedValue({
      sessionId: 'session-1',
      provider: 'microsoft',
      userCode: 'CODE-1234',
      verificationUri: 'https://microsoft.com/devicelogin',
      message: 'Enter the code CODE-1234',
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      intervalSeconds: 1,
    });
    h.pollEmailSignIn.mockResolvedValue({ status: 'complete', account: { email: 'brandon@contoso.com' } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults an Outlook preset to signing in, with no password option', () => {
    renderModal();

    fireEvent.click(screen.getByText('outlook'));

    // Microsoft retired passwords, so there is nothing to choose: the sign-in is
    // shown as the provider's only method and no password field is rendered.
    expect(screen.queryByTestId('auth-mode')).toBeNull();
    expect(screen.queryByTestId('auth-mode-password')).toBeNull();
    expect(screen.getByTestId('auth-method-fixed').textContent).toMatch(/Sign in with Microsoft/);
    expect(screen.getByTestId('auth-mode-hint').textContent).toMatch(/retired password authentication/);
    expect(screen.getByTestId('oauth-sign-in')).toBeTruthy();
    expect(screen.queryByPlaceholderText('App password')).toBeNull();
  });

  it.each([
    ['yahoo', 'App password'],
    ['icloud', 'App password'],
  ])('keeps the %s preset on its %s flow with no sign-in toggle', (preset, passwordLabel) => {
    renderModal();

    fireEvent.click(screen.getByText(preset));

    // One method means one flow: no segmented control, and the Microsoft sign-in
    // is nowhere on screen (the regression this suite was extended for).
    expect(screen.queryByTestId('auth-mode')).toBeNull();
    expect(screen.queryByTestId('auth-mode-oauth2')).toBeNull();
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();
    expect(screen.getByPlaceholderText(passwordLabel)).toBeTruthy();
  });

  it('offers Gmail both flows, and still starts on the app password', () => {
    renderModal();

    fireEvent.click(screen.getByText('gmail'));

    // Google's device flow shipped, so the toggle exists now …
    expect(screen.getByTestId('auth-mode')).toBeTruthy();
    expect(screen.getByTestId('auth-mode-oauth2')).toBeTruthy();
    // … and the app password stays the default: it needs no Google Cloud project, so the first
    // run does not begin with a client-id form.
    expect(screen.getByPlaceholderText('App password')).toBeTruthy();
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();
  });

  it('asks a Google sign-in for the client secret its flow needs', () => {
    renderModal();

    fireEvent.click(screen.getByText('gmail'));
    fireEvent.click(screen.getByTestId('auth-mode-oauth2'));

    // Google's TV/limited-input flow is a confidential client, so the field exists — and the
    // sign-in button stays disabled until it is filled.
    expect(screen.getByTestId('oauth-client-secret')).toBeTruthy();
    fireEvent.change(screen.getByTestId('oauth-client-id'), { target: { value: 'client-123' } });
    expect(screen.getByTestId('oauth-sign-in').hasAttribute('disabled')).toBe(true);

    fireEvent.change(screen.getByTestId('oauth-client-secret'), { target: { value: 'shhh' } });
    expect(screen.getByTestId('oauth-sign-in').hasAttribute('disabled')).toBe(false);
  });

  it('never offers OAuth on a classic IMAP account', () => {
    renderModal();

    // Nothing selected yet: this is the plain IMAP/SMTP setup.
    expect(screen.queryByTestId('auth-mode')).toBeNull();
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();
    expect(screen.getByTestId('auth-method-fixed').textContent).toMatch(/Password/);

    // Entering a server by hand must not reveal an OAuth flow either.
    fireEvent.change(imapHostInput(), { target: { value: 'imap.example.com' } });
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();

    // And the explicit Custom IMAP chip returns to that setup from a preset.
    fireEvent.click(screen.getByText('outlook'));
    expect(screen.getByTestId('oauth-sign-in')).toBeTruthy();
    fireEvent.click(screen.getByText('Custom IMAP'));
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();
  });

  it('clears a completed Microsoft sign-in when switching to a provider without OAuth', async () => {
    renderModal();

    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'client-1' } });
    fireEvent.click(signInButton());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2100);
    expect(screen.getByText(/Signed in as brandon@contoso\.com/)).toBeTruthy();

    fireEvent.click(screen.getByText('gmail'));

    // The Microsoft session must not leak into a provider that has no OAuth path.
    expect(screen.queryByTestId('oauth-sign-in')).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();

    fireEvent.change(emailInput(), { target: { value: 'brandon@gmail.com' } });
    fireEvent.click(saveButton());

    const [saved] = h.onSave.mock.calls[0] as [Record<string, unknown>, string | undefined];
    expect(saved).toMatchObject({ provider: 'gmail', authMethod: 'password' });
    expect(saved.oauthProvider).toBeUndefined();
  });

  it('explains why testing is blocked while signed out', () => {
    renderModal();

    fireEvent.click(screen.getByText('outlook'));

    expect(testButton().disabled).toBe(true);
    expect(screen.getByTestId('blocked-reason').textContent).toMatch(/Sign in with Microsoft/);
  });

  /** Click through the device-code flow to a completed sign-in. */
  async function completeSignIn(): Promise<void> {
    fireEvent.click(signInButton());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2100);
  }

  it('enables Test Connection and Save from the sign-in alone, with no typed address', async () => {
    renderModal();
    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'client-1' } });

    // Nothing is typed into the IMAP tab yet, so testing must still be blocked…
    expect(testButton().disabled).toBe(true);
    expect(saveButton().disabled).toBe(true);

    await completeSignIn();

    // …and the sign-in itself supplies the mailbox address (from the token
    // claims, which is why the modal used to stay stuck with both buttons off).
    expect(emailInput().value).toBe('brandon@contoso.com');
    expect(testButton().disabled).toBe(false);
    expect(saveButton().disabled).toBe(false);
    expect(screen.queryByTestId('blocked-reason')).toBeNull();
  });

  it('tests the account with the signed-in token', async () => {
    h.testEmailConnection.mockResolvedValue({
      success: false,
      imap: {
        success: false,
        error: 'NO AUTHENTICATE failed.',
        diagnostics: {
          host: 'outlook.office365.com',
          port: 993,
          tls: true,
          starttls: false,
          authMechanism: 'XOAUTH2',
          serverSupportsXoauth2: true,
          token: { decodable: true, audience: 'https://graph.microsoft.com', scopes: ['IMAP.AccessAsUser.All'] },
          rawError: 'NO AUTHENTICATE failed.',
        },
      },
      smtp: null,
      hint: 'Add the delegated permission IMAP.AccessAsUser.All under "Office 365 Exchange Online".',
    } as EmailConnectionTestResult);
    renderModal();
    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'client-1' } });
    await completeSignIn();

    fireEvent.click(testButton());
    // Fake timers are active here, so flush the store promise and read synchronously.
    await vi.advanceTimersByTimeAsync(0);

    const payload = h.testEmailConnection.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.email).toBe('brandon@contoso.com');
    expect(payload.oauthSessionId).toBe('session-1');

    // The diagnostics make the cause visible instead of leaving it to guesswork.
    const diagnostics = screen.getByTestId('imap-diagnostics');
    expect(diagnostics.textContent).toMatch(/XOAUTH2/);
    expect(diagnostics.textContent).toMatch(/token audience: https:\/\/graph\.microsoft\.com/);
    expect(diagnostics.textContent).toMatch(/server said: NO AUTHENTICATE failed\./);
    expect(screen.getByText(/"Office 365 Exchange Online"/)).toBeTruthy();
  });

  it('offers the device code and completes the sign-in', async () => {
    renderModal();
    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'client-1' } });

    fireEvent.click(signInButton());
    await vi.advanceTimersByTimeAsync(0);

    expect(h.startEmailSignIn).toHaveBeenCalledWith('microsoft', { clientId: 'client-1', tenant: 'common' });
    expect(screen.getByTestId('oauth-user-code').textContent).toBe('CODE-1234');

    await vi.advanceTimersByTimeAsync(2100);

    expect(h.pollEmailSignIn).toHaveBeenCalledWith('microsoft', 'session-1');
    expect(screen.getByText(/Signed in as brandon@contoso\.com/)).toBeTruthy();
  });

  it('keeps Save disabled until the sign-in completes, then attaches the session', async () => {
    renderModal();
    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'client-1' } });
    fireEvent.change(emailInput(), { target: { value: 'brandon@contoso.com' } });

    expect(saveButton().disabled).toBe(true);

    fireEvent.click(signInButton());
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2100);

    expect(saveButton().disabled).toBe(false);

    fireEvent.click(saveButton());

    const [savedConfig, sessionId] = h.onSave.mock.calls[0] as [Record<string, unknown>, string | undefined];
    expect(savedConfig).toMatchObject({ authMethod: 'oauth2', oauthProvider: 'microsoft', oauthClientId: 'client-1' });
    expect(savedConfig.imapPassword).toBeUndefined();
    expect(sessionId).toBe('session-1');
  });

  it('surfaces a sign-in failure and stays in password-free mode', async () => {
    h.startEmailSignIn.mockRejectedValue(new Error('An application (client) ID is required to sign in.'));
    renderModal();

    fireEvent.click(screen.getByText('outlook'));
    fireEvent.change(clientIdInput(), { target: { value: 'x' } });
    fireEvent.click(signInButton());
    await vi.advanceTimersByTimeAsync(0);

    expect(screen.getByText('An application (client) ID is required to sign in.')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it('does not render an app-password option for a provider that retired it', () => {
    renderModal();

    fireEvent.click(screen.getByText('outlook'));

    // The segment does not exist at all — there is nothing to click, disabled or not.
    expect(screen.queryByTestId('auth-mode-password')).toBeNull();
    expect(screen.queryByPlaceholderText('App password')).toBeNull();
    expect(screen.getByTestId('oauth-sign-in')).toBeTruthy();
  });
});

describe('EmailAccountModal editing an existing account', () => {
  const saveChangesButton = () => screen.getByText('Save Changes').closest('button') as HTMLButtonElement;

  it('lets the account be edited without signing in again', () => {
    renderEditModal();

    expect(screen.getByRole('heading', { name: 'Edit Email Account' })).toBeTruthy();
    // The tokens are already stored server-side, so a fresh sign-in is not
    // required just to rename the account or change its interval.
    expect(saveChangesButton().disabled).toBe(false);
    expect(screen.queryByTestId('needs-auth-banner')).toBeNull();
    expect((screen.getByDisplayValue('outlook.office365.com') as HTMLInputElement).value).toBe('outlook.office365.com');
  });

  it('saves the edit through the same callback, with no sign-in session attached', () => {
    renderEditModal();

    fireEvent.click(saveChangesButton());

    const [savedConfig, sessionId] = h.onSave.mock.calls[0] as [Record<string, unknown>, string | undefined];
    expect(savedConfig.id).toBe('acc-1');
    expect(sessionId).toBeUndefined();
    expect(h.onClose).toHaveBeenCalled();
  });

  it('explains that a refused sign-in has to be repaired, not just re-saved', () => {
    renderEditModal({ status: 'needs_auth', lastError: 'The saved sign-in is no longer valid.' });

    expect(screen.getByTestId('needs-auth-banner').textContent).toContain('The saved sign-in is no longer valid.');
    expect(screen.getByTestId('oauth-sign-in')).toBeTruthy();
  });

  it('has no accessibility violations in the edit flow', async () => {
    renderEditModal();

    // `document.body`, not the render container: the modal portals, so a scoped
    // check would silently report clean (see `test/axe.ts`).
    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });

  it('has no accessibility violations in the new-account flow', async () => {
    renderModal();

    expect(describeViolations(await axeViolations(document.body))).toBe('');
  });
});
