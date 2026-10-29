import { useState } from 'react';
import { X, Mail, RefreshCw, CheckCircle, AlertCircle, Eye, EyeOff, Info, KeyRound } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  defaultEmailSignInMethod,
  emailAuthGuidance,
  emailSignInOptions,
  EMAIL_OAUTH_REQUIRES_CLIENT_SECRET,
} from '@lofiaistudio/shared';
import type {
  EmailAccountConfig,
  EmailConnectionTestResult,
  EmailOAuthTenant,
  EmailProviderId,
  EmailSignInMethod,
} from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { OAuthSignInSection } from './OAuthSignInSection';
import { calendarSyncMechanism } from '@lofiaistudio/shared';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/field';

interface EmailAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: EmailAccountConfig, oauthSessionId?: string, calendarOAuthSessionId?: string) => void;
  initialConfig?: Partial<EmailAccountConfig>;
}

const DEFAULT_CONFIG: EmailAccountConfig = {
  id: '',
  provider: 'email',
  label: '',
  email: '',
  imapHost: '',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: '',
  imapPassword: '',
  smtpHost: '',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: '',
  smtpPassword: '',
  syncEnabled: true,
  syncIntervalMinutes: 5,
  status: 'disconnected',
  createdAt: '',
  updatedAt: '',
};

const PRESETS: Record<string, Partial<EmailAccountConfig>> = {
  gmail: {
    provider: 'gmail',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  outlook: {
    provider: 'outlook',
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  yahoo: {
    provider: 'yahoo',
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
  icloud: {
    provider: 'icloud',
    imapHost: 'imap.mail.me.com',
    imapPort: 993,
    imapSecurity: 'ssl',
    smtpHost: 'smtp.mail.me.com',
    smtpPort: 587,
    smtpSecurity: 'starttls',
  },
};

export function EmailAccountModal({ isOpen, onClose, onSave, initialConfig }: EmailAccountModalProps) {
  const testEmailConnection = useInboxStore((state) => state.testEmailConnection);
  const [config, setConfig] = useState<EmailAccountConfig>({
    ...DEFAULT_CONFIG,
    ...initialConfig,
    provider: (initialConfig?.provider as EmailAccountConfig['provider']) || 'email',
  });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<EmailConnectionTestResult | null>(null);
  const [showImapPassword, setShowImapPassword] = useState(false);
  const [showSmtpPassword, setShowSmtpPassword] = useState(false);
  const [activeTab, setActiveTab] = useState<'imap' | 'smtp' | 'settings'>('imap');
  /**
   * The sign-in method the user asked for. It is only a *request*: `authMode`
   * below clamps it to a method the selected provider actually supports, so
   * switching presets can never leave the previous provider's flow on screen.
   */
  const [requestedMethod, setRequestedMethod] = useState<EmailSignInMethod>(
    initialConfig?.authMethod === 'oauth2' ? 'oauth2' : 'password',
  );
  const [oauthClientId, setOauthClientId] = useState(initialConfig?.oauthClientId ?? '');
  // Never persisted: the server needs it for this sign-in only (Google's confidential client).
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthTenant, setOauthTenant] = useState<EmailOAuthTenant>(initialConfig?.oauthTenant ?? 'common');
  const [oauthSessionId, setOauthSessionId] = useState<string | undefined>();
  /** A completed *calendar* consent, kept apart from the mail one. */
  const [calendarSessionId, setCalendarSessionId] = useState<string | undefined>();
  const [oauthSignedInEmail, setOauthSignedInEmail] = useState<string | undefined>();

  if (!isOpen) return null;

  const guidance = emailAuthGuidance(config.provider);
  /** Every sign-in method this provider can actually use, in display order. */
  const signInOptions = emailSignInOptions(config.provider);
  /**
   * The one selected method. Providers with a single method (Outlook → OAuth,
   * everyone else → password) never render a toggle at all; this simply is that
   * method, so the modal cannot show a flow the provider would refuse.
   */
  const selectedOption = signInOptions.find((option) => option.method === requestedMethod) ?? signInOptions[0]!;
  const authMode = selectedOption.method;
  const usesOAuth = authMode === 'oauth2';
  /**
   * Editing an account that was already saved: its tokens live on the server, so
   * a fresh sign-in is only needed to *replace* them (repairing a refused
   * sign-in, or switching mailbox) — not to change a label.
   */
  const isEditing = Boolean(initialConfig?.id);
  const hasStoredSignIn =
    isEditing &&
    initialConfig?.authMethod === 'oauth2' &&
    Boolean(initialConfig?.oauthRefreshToken || initialConfig?.oauthAccessToken);
  const signedIn = usesOAuth && (Boolean(oauthSessionId) || hasStoredSignIn);
  // A completed sign-in knows the mailbox address even if the user never typed it.
  const effectiveEmail = config.email || oauthSignedInEmail || '';
  const canTest = Boolean(config.imapHost) && Boolean(effectiveEmail) && (!usesOAuth || signedIn);
  const canSave = canTest && (isEditing || Boolean(config.smtpHost));

  const blockedReason = canTest
    ? undefined
    : usesOAuth && !signedIn
      ? `${selectedOption.label} to enable testing and saving.`
      : !config.imapHost
        ? 'Choose a provider preset or enter the IMAP server address.'
        : !effectiveEmail
          ? 'Enter the mailbox address.'
          : !config.smtpHost
            ? 'Enter the SMTP server address to save the account.'
            : undefined;

  /** The config as it will be sent to the server (auth fields included). */
  const outgoingConfig: EmailAccountConfig = {
    ...config,
    email: effectiveEmail,
    imapUsername: config.imapUsername || effectiveEmail,
    smtpUsername: config.smtpUsername || effectiveEmail,
    authMethod: authMode,
    // Taken from the selected option, which only exists when the provider has an
    // OAuth path — an account can never be stored as `oauth2` without a provider.
    ...defined('oauthProvider', usesOAuth ? selectedOption.oauthProvider : undefined),
    ...defined('oauthClientId', usesOAuth ? oauthClientId.trim() || undefined : undefined),
    ...defined('oauthTenant', usesOAuth ? oauthTenant : undefined),
  };

  // Modern Auth replaces passwords, so never send password fields along for an
  // OAuth account: the keys are dropped rather than set to `undefined`, which
  // `exactOptionalPropertyTypes` rules out (and which the spread above would
  // otherwise keep as empty strings).
  if (usesOAuth) {
    delete outgoingConfig.imapPassword;
    delete outgoingConfig.smtpPassword;
  }

  const clearSignIn = () => {
    setOauthSessionId(undefined);
    setOauthSignedInEmail(undefined);
  };

  const updateConfig = (updates: Partial<EmailAccountConfig>) => {
    setConfig((prev) => ({ ...prev, ...updates }));
    setTestResult(null);
  };

  /** Apply a quick setup and snap the sign-in method to that provider's reality. */
  const applyPreset = (preset: string) => {
    const presetConfig = PRESETS[preset];
    if (!presetConfig) return;
    const provider = preset as EmailProviderId;
    clearSignIn();
    updateConfig({ ...presetConfig, provider });
    setRequestedMethod(defaultEmailSignInMethod(provider));
  };

  /**
   * Return to a plain IMAP/SMTP setup (no preset, password only). Without this a
   * user who picked a preset has no way back to a classic server config.
   */
  const applyCustomImap = () => {
    clearSignIn();
    updateConfig({ provider: 'email' });
    setRequestedMethod('password');
  };

  const switchAuthMode = (mode: EmailSignInMethod) => {
    // Only methods this provider supports are selectable, which also blocks a
    // programmatic click on a method that is not on screen.
    if (!signInOptions.some((option) => option.method === mode)) return;
    setRequestedMethod(mode);
    setTestResult(null);
    if (mode !== 'oauth2') clearSignIn();
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testEmailConnection({
        ...outgoingConfig,
        ...(oauthSessionId ? { oauthSessionId } : {}),
      } as Partial<EmailAccountConfig>);
      setTestResult(result);
    } catch (err) {
      setTestResult({
        success: false,
        imap: { success: false, error: (err as Error).message },
        smtp: null,
        hint: (err as Error).message,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    void onSave(outgoingConfig, oauthSessionId, calendarSessionId);
    onClose();
  };
  const lb = 'block text-xs font-medium mb-1';

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-[var(--border-c)] bg-[var(--bg-2)]">
          <div className="flex items-center justify-between p-4 border-b border-[var(--border-c)]">
            <div className="flex items-center gap-2">
              <Mail size={18} />
              <Dialog.Title className="text-base font-semibold">
                {isEditing ? 'Edit Email Account' : 'Connect Email Account'}
              </Dialog.Title>
            </div>
            <Dialog.Description className="sr-only">
              Configure the IMAP and SMTP settings for this mailbox.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button className="p-1 hover:bg-[var(--bg-3)] rounded" aria-label="Close">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          {initialConfig?.status === 'needs_auth' && (
            <div
              className="p-3 mx-4 mt-4 rounded border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-300"
              data-testid="needs-auth-banner"
            >
              {initialConfig.lastError ?? 'This account needs a new sign-in.'} Sign in again below to repair it.
            </div>
          )}
          <div className="p-4 border-b border-[var(--border-c)]">
            <div className={lb}>Quick Setup</div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Quick Setup">
              {Object.keys(PRESETS).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  aria-pressed={config.provider === preset}
                  className={`px-3 py-1.5 text-xs rounded border capitalize ${
                    config.provider === preset
                      ? 'border-[var(--accent)] text-[var(--accent)]'
                      : 'border-[var(--border-c)] hover:bg-[var(--bg-3)]'
                  }`}
                >
                  {preset}
                </button>
              ))}
              <button
                type="button"
                onClick={applyCustomImap}
                aria-pressed={config.provider === 'email'}
                title="Set up any IMAP/SMTP mailbox (no OAuth)"
                className={`px-3 py-1.5 text-xs rounded border ${
                  config.provider === 'email'
                    ? 'border-[var(--accent)] text-[var(--accent)]'
                    : 'border-[var(--border-c)] hover:bg-[var(--bg-3)]'
                }`}
              >
                Custom IMAP
              </button>
            </div>
            <div className="mt-3 flex items-start gap-2 text-[11px] text-[var(--text-3)]">
              <Info size={12} className="mt-[2px] shrink-0" />
              <span>
                <strong className="text-[var(--text-2)]">{guidance.label}:</strong> {guidance.summary}
                {guidance.helpUrl && (
                  <a className="underline ml-1" href={guidance.helpUrl} target="_blank" rel="noreferrer">
                    Learn more
                  </a>
                )}
              </span>
            </div>
          </div>
          <div className="flex border-b border-[var(--border-c)]">
            {(['imap', 'smtp', 'settings'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-1 px-4 py-2 text-xs font-medium uppercase ${activeTab === tab ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]' : 'text-[var(--text-3)]'}`}
              >
                {tab === 'imap' ? 'IMAP (Receive)' : tab === 'smtp' ? 'SMTP (Send)' : 'Settings'}
              </button>
            ))}
          </div>
          <div className="p-4">
            <div className="mb-4">
              {signInOptions.length > 1 ? (
                <>
                  <div className={lb}>Sign-in method</div>
                  <div
                    className="inline-flex rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-0.5"
                    role="group"
                    aria-label="Sign-in method"
                    data-testid="auth-mode"
                  >
                    {signInOptions.map((option) => (
                      <button
                        key={option.method}
                        type="button"
                        onClick={() => switchAuthMode(option.method)}
                        className={
                          authMode === option.method
                            ? 'cursor-pointer rounded bg-[var(--bg-4)] px-3 py-[5px] text-[12.5px] font-medium text-[var(--text-0)] transition-colors'
                            : 'cursor-pointer rounded px-3 py-[5px] text-[12.5px] font-medium text-[var(--text-2)] transition-colors'
                        }
                        aria-pressed={authMode === option.method}
                        data-testid={`auth-mode-${option.method}`}
                      >
                        {option.method === 'oauth2' ? <KeyRound size={12} /> : null}
                        {option.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                /*
                 * One method means there is nothing to choose: the provider either
                 * retired passwords (Microsoft) or has no OAuth path at all. Showing
                 * a toggle here is what used to offer "Sign in with Microsoft" on
                 * Gmail and an OAuth flow on a classic IMAP account.
                 */
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-2)]" data-testid="auth-method-fixed">
                  {authMode === 'oauth2' ? <KeyRound size={12} /> : null}
                  <span className="font-medium">{selectedOption.label}</span>
                </div>
              )}
              <p className="text-[10px] text-[var(--text-3)] mt-1.5" data-testid="auth-mode-hint">
                {selectedOption.note}
              </p>
            </div>

            {usesOAuth && selectedOption.oauthProvider ? (
              <OAuthSignInSection
                provider={selectedOption.oauthProvider}
                clientId={oauthClientId}
                clientSecret={oauthClientSecret}
                tenant={oauthTenant}
                {...defined('signedInEmail', oauthSignedInEmail)}
                onClientIdChange={setOauthClientId}
                onClientSecretChange={setOauthClientSecret}
                onTenantChange={setOauthTenant}
                onSignedIn={({ sessionId, email }) => {
                  setOauthSessionId(sessionId);
                  setOauthSignedInEmail(email);
                  if (email) updateConfig({ email, imapUsername: email, smtpUsername: email });
                }}
                onSignOut={clearSignIn}
              />
            ) : null}

            {/*
              Calendar consent. Microsoft has no CalDAV endpoint and AAD issues one
              token per resource, so an Outlook mailbox needs this second sign-in
              before its calendar can be read or written. It appears only for a
              saved account — the consent attaches to an account id. Other
              providers reuse the account's own credentials, so they need none.
            */}
            {config.id && calendarSyncMechanism(config.provider) === 'graph' && selectedOption.oauthProvider ? (
              <div className="mt-4 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-3">
                <div className="mb-1 text-xs font-semibold text-[var(--text-1)]">Calendar</div>
                <p className="mb-2 text-[11px] text-[var(--text-3)]">
                  {config.calendarOAuthRefreshToken || calendarSessionId
                    ? 'Calendar access granted. Events sync from the Calendar panel.'
                    : 'Grant calendar access to read and write this mailbox’s calendar. The mail sign-in cannot be reused — Microsoft issues one token per service.'}
                </p>
                <OAuthSignInSection
                  provider={selectedOption.oauthProvider}
                  clientId={oauthClientId}
                  clientSecret={oauthClientSecret}
                  tenant={oauthTenant}
                  purpose="calendar"
                  testIdPrefix="oauth-calendar"
                  disabled={
                    !oauthClientId.trim() ||
                    (EMAIL_OAUTH_REQUIRES_CLIENT_SECRET[selectedOption.oauthProvider] && !oauthClientSecret.trim())
                  }
                  {...defined(
                    'signedInEmail',
                    config.calendarOAuthRefreshToken || calendarSessionId ? config.email : undefined,
                  )}
                  onClientIdChange={setOauthClientId}
                  onClientSecretChange={setOauthClientSecret}
                  onTenantChange={setOauthTenant}
                  onSignedIn={({ sessionId }) => setCalendarSessionId(sessionId)}
                  onSignOut={() => setCalendarSessionId(undefined)}
                />
              </div>
            ) : null}

            {activeTab === 'imap' && (
              <div className="space-y-3">
                <Field label="Email Address">
                  <Input
                    type="email"
                    placeholder="you@example.com"
                    value={config.email}
                    onChange={(e) => updateConfig({ email: e.target.value, imapUsername: e.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="IMAP Server">
                    <Input
                      placeholder="imap.example.com"
                      value={config.imapHost}
                      onChange={(e) => updateConfig({ imapHost: e.target.value })}
                    />
                  </Field>
                  <Field label="Port">
                    <Input
                      type="number"
                      value={config.imapPort}
                      onChange={(e) => updateConfig({ imapPort: parseInt(e.target.value) || 993 })}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Security">
                    <Select
                      value={config.imapSecurity}
                      onChange={(e) => updateConfig({ imapSecurity: e.target.value as 'ssl' | 'starttls' | 'none' })}
                    >
                      <option value="ssl">SSL/TLS</option>
                      <option value="starttls">STARTTLS</option>
                      <option value="none">None</option>
                    </Select>
                  </Field>
                  <Field label="Username">
                    <Input
                      placeholder={config.email || 'username'}
                      value={config.imapUsername}
                      onChange={(e) => updateConfig({ imapUsername: e.target.value })}
                    />
                  </Field>
                </div>
                {!usesOAuth && (
                  <Field label={guidance.passwordLabel}>
                    <div className="relative">
                      <Input
                        type={showImapPassword ? 'text' : 'password'}
                        placeholder={guidance.passwordLabel}
                        value={config.imapPassword}
                        onChange={(e) => updateConfig({ imapPassword: e.target.value })}
                      />
                      <button
                        onClick={() => setShowImapPassword(!showImapPassword)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-3)]"
                        aria-label={showImapPassword ? 'Hide password' : 'Show password'}
                      >
                        {showImapPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-[var(--text-3)]">
                      {guidance.passwordLabel === 'App password'
                        ? `Create an app password with ${guidance.label} — your account password will be refused.`
                        : 'Use your mailbox password.'}
                    </p>
                  </Field>
                )}
                {/* The caption has to live inside the label: a label that wraps a
                    control but carries no text names nothing. */}
                <label className="flex cursor-pointer items-center gap-3">
                  <Input
                    type="checkbox"
                    checked={config.allowInvalidCert === true}
                    onChange={(e) => updateConfig({ allowInvalidCert: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-[var(--bg-3)] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--accent)]"></div>
                  <span className="text-xs">Allow invalid TLS certificate (self-hosted servers only)</span>
                </label>
              </div>
            )}
            {activeTab === 'smtp' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="SMTP Server">
                    <Input
                      placeholder="smtp.example.com"
                      value={config.smtpHost}
                      onChange={(e) => updateConfig({ smtpHost: e.target.value })}
                    />
                  </Field>
                  <Field label="Port">
                    <Input
                      type="number"
                      value={config.smtpPort}
                      onChange={(e) => updateConfig({ smtpPort: parseInt(e.target.value) || 587 })}
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Security">
                    <Select
                      value={config.smtpSecurity}
                      onChange={(e) => updateConfig({ smtpSecurity: e.target.value as 'ssl' | 'starttls' | 'none' })}
                    >
                      <option value="starttls">STARTTLS</option>
                      <option value="ssl">SSL/TLS</option>
                      <option value="none">None</option>
                    </Select>
                  </Field>
                  <Field label="Username">
                    <Input
                      placeholder={config.email || 'username'}
                      value={config.smtpUsername}
                      onChange={(e) => updateConfig({ smtpUsername: e.target.value })}
                    />
                  </Field>
                </div>
                {!usesOAuth && (
                  <Field label={guidance.passwordLabel}>
                    <div className="relative">
                      <Input
                        type={showSmtpPassword ? 'text' : 'password'}
                        placeholder={guidance.passwordLabel}
                        value={config.smtpPassword}
                        onChange={(e) => updateConfig({ smtpPassword: e.target.value })}
                      />
                      <button
                        onClick={() => setShowSmtpPassword(!showSmtpPassword)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-3)]"
                        aria-label={showSmtpPassword ? 'Hide password' : 'Show password'}
                      >
                        {showSmtpPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </Field>
                )}
                {usesOAuth && (
                  <p className="text-[11px] text-[var(--text-3)]">
                    Sending uses the same token sign-in (SMTP XOAUTH2) — no password is stored.
                  </p>
                )}
              </div>
            )}
            {activeTab === 'settings' && (
              <div className="space-y-3">
                <Field label="Account Label">
                  <Input
                    placeholder="My Email"
                    value={config.label}
                    onChange={(e) => updateConfig({ label: e.target.value })}
                  />
                </Field>
                {/* The caption has to live inside the label: a label that wraps a
                    control but carries no text names nothing. */}
                <label className="flex cursor-pointer items-center gap-3">
                  <Input
                    type="checkbox"
                    checked={config.syncEnabled}
                    onChange={(e) => updateConfig({ syncEnabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-[var(--bg-3)] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--accent)]"></div>
                  <span className="text-xs">Enable automatic sync</span>
                </label>
                {config.syncEnabled && (
                  <Field label="Sync Interval">
                    <Select
                      value={config.syncIntervalMinutes}
                      onChange={(e) => updateConfig({ syncIntervalMinutes: parseInt(e.target.value) })}
                    >
                      <option value={1}>Every minute</option>
                      <option value={5}>Every 5 min</option>
                      <option value={15}>Every 15 min</option>
                      <option value={30}>Every 30 min</option>
                      <option value={60}>Every hour</option>
                    </Select>
                  </Field>
                )}
              </div>
            )}
          </div>
          {testResult && (
            <div className="mx-4 mb-3 space-y-2">
              <div
                className={`p-3 rounded text-xs flex items-start gap-2 ${testResult.success ? 'bg-green-900/20 text-green-400' : 'bg-red-900/20 text-red-400'}`}
              >
                {testResult.success ? (
                  <CheckCircle size={14} className="shrink-0 mt-[1px]" />
                ) : (
                  <AlertCircle size={14} className="shrink-0 mt-[1px]" />
                )}
                <span className="whitespace-pre-line">
                  {testResult.success
                    ? `Connection successful${testResult.smtp ? ' — IMAP and SMTP both work.' : ' — IMAP works.'}`
                    : (testResult.hint ?? 'Connection failed')}
                </span>
              </div>
              {!testResult.success && testResult.smtpHint && testResult.smtpHint !== testResult.hint && (
                <div
                  className="p-3 rounded text-xs bg-amber-900/20 text-amber-300 flex items-start gap-2"
                  data-testid="smtp-hint"
                >
                  <AlertCircle size={14} className="shrink-0 mt-[1px]" />
                  <span className="whitespace-pre-line">{testResult.smtpHint}</span>
                </div>
              )}
              <div className="text-[11px] text-[var(--text-3)] space-y-1">
                <div>
                  {testResult.imap.success ? '✓' : '✕'} IMAP
                  {testResult.imap.success && testResult.imap.folders?.length
                    ? ` — ${testResult.imap.folders.length} folders found`
                    : ''}
                  {testResult.imap.error ? ` — ${testResult.imap.error}` : ''}
                </div>
                {testResult.smtp && (
                  <div>
                    {testResult.smtp.success ? '✓' : '✕'} SMTP
                    {testResult.smtp.error ? ` — ${testResult.smtp.error}` : ''}
                  </div>
                )}
              </div>
              {testResult.imap.diagnostics && (
                <div
                  className="text-[10px] text-[var(--text-3)] font-mono space-y-0.5 break-words"
                  data-testid="imap-diagnostics"
                >
                  <div>
                    {testResult.imap.diagnostics.authMechanism} · {testResult.imap.diagnostics.host}:
                    {testResult.imap.diagnostics.port}
                    {testResult.imap.diagnostics.tls
                      ? ' (TLS)'
                      : testResult.imap.diagnostics.starttls
                        ? ' (STARTTLS)'
                        : ''}
                  </div>
                  {(testResult.imap.diagnostics.serverSupportsXoauth2 !== undefined ||
                    testResult.imap.diagnostics.logindisabledAdvertised !== undefined) && (
                    <div data-testid="imap-capabilities">
                      server advertised:{' '}
                      {testResult.imap.diagnostics.serverSupportsXoauth2 ? 'AUTH=XOAUTH2' : 'no AUTH=XOAUTH2'}
                      {testResult.imap.diagnostics.logindisabledAdvertised ? ' · LOGINDISABLED' : ''}
                    </div>
                  )}
                  {testResult.imap.diagnostics.token?.audience && (
                    <div>token audience: {testResult.imap.diagnostics.token.audience}</div>
                  )}
                  {testResult.imap.diagnostics.token?.scopes?.length ? (
                    <div>token scopes: {testResult.imap.diagnostics.token.scopes.join(' ')}</div>
                  ) : null}
                  {testResult.imap.diagnostics.rawError && (
                    <div>server said: {testResult.imap.diagnostics.rawError}</div>
                  )}
                </div>
              )}
              {testResult.warnings?.map((warning) => (
                <div key={warning} className="text-[11px] text-amber-400 flex items-start gap-2">
                  <Info size={12} className="mt-[2px] shrink-0" />
                  {warning}
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between gap-3 p-4 border-t border-[var(--border-c)]">
            <div className="min-w-0">
              <button
                onClick={testConnection}
                disabled={testing || !canTest}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] flex items-center gap-1"
              >
                <RefreshCw size={12} className={testing ? 'spin' : ''} />
                {testing ? 'Testing...' : 'Test Connection'}
              </button>
              {blockedReason && (
                <p className="text-[10px] text-amber-400 mt-1" data-testid="blocked-reason">
                  {blockedReason}
                </p>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                onClick={onClose}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={!canSave}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
              >
                {isEditing ? 'Save Changes' : 'Save Account'}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
