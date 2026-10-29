import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle, ExternalLink, Info, Loader2 } from 'lucide-react';
import { EMAIL_OAUTH_PROVIDER_LABELS, EMAIL_OAUTH_REQUIRES_CLIENT_SECRET } from '@lofiaistudio/shared';
import type { EmailOAuthDeviceCodeChallenge, EmailOAuthProviderId, EmailOAuthTenant } from '@lofiaistudio/shared';
import { defined } from '@lofiaistudio/shared';
import { useInboxStore } from '@/stores/inboxStore';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/field';

/**
 * Where the user registers the app that performs the device-code sign-in.
 * Kept per provider so the copy never tells a Gmail user to open Entra ID.
 */
const PROVIDER_HELP: Record<EmailOAuthProviderId, string> = {
  microsoft:
    'Register an app in Microsoft Entra ID (public client with device code enabled), then paste its application (client) ID here.',
  google:
    'Create an OAuth client in the Google Cloud console (TV and limited-input device type), then paste its client ID here.',
};

/**
 * Device-code sign-in for providers that require Modern Auth (Microsoft 365 /
 * Outlook.com today). The server holds the tokens; this component only shows the
 * user code, polls for completion, and hands the opaque session id back to the
 * modal.
 */
export interface OAuthSignInSectionProps {
  provider: EmailOAuthProviderId;
  clientId: string;
  /**
   * Confidential clients (Google's TV/limited-input flow) need this as well as the id.
   *
   * The server also accepts `GOOGLE_OAUTH_CLIENT_SECRET` from its environment, so a
   * deployment can keep the secret out of a browser form entirely.
   */
  clientSecret: string;
  tenant: EmailOAuthTenant;
  signedInEmail?: string;
  disabled?: boolean;
  /**
   * `calendar` asks for the calendar scopes instead of the mail ones.
   *
   * AAD issues one token per resource, so an Outlook mailbox needs a *second*
   * consent before its calendar can be read — this is the switch for that.
   */
  purpose?: 'mail' | 'calendar';
  /**
   * Prefix for this section's `data-testid`s. The account modal renders a second
   * instance for the calendar consent, so the two must not collide.
   */
  testIdPrefix?: string;
  onClientIdChange: (value: string) => void;
  onClientSecretChange: (value: string) => void;
  onTenantChange: (value: EmailOAuthTenant) => void;
  onSignedIn: (input: { sessionId: string; email?: string }) => void;
  onSignOut: () => void;
}

type SignInState =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'waiting'; challenge: EmailOAuthDeviceCodeChallenge }
  | { phase: 'complete'; email?: string }
  | { phase: 'error'; error: string };

export function OAuthSignInSection({
  provider,
  clientId,
  clientSecret,
  tenant,
  signedInEmail,
  disabled,
  purpose = 'mail',
  testIdPrefix = 'oauth',
  onClientIdChange,
  onClientSecretChange,
  onTenantChange,
  onSignedIn,
  onSignOut,
}: OAuthSignInSectionProps) {
  const startEmailSignIn = useInboxStore((state) => state.startEmailSignIn);
  const pollEmailSignIn = useInboxStore((state) => state.pollEmailSignIn);
  const cancelEmailSignIn = useInboxStore((state) => state.cancelEmailSignIn);

  const needsSecret = EMAIL_OAUTH_REQUIRES_CLIENT_SECRET[provider];
  const [state, setState] = useState<SignInState>(
    signedInEmail ? { phase: 'complete', email: signedInEmail } : { phase: 'idle' },
  );

  const begin = useCallback(async () => {
    setState({ phase: 'starting' });
    try {
      const challenge = await startEmailSignIn(provider, {
        clientId,
        ...(needsSecret ? { clientSecret } : {}),
        tenant,
        ...(purpose === 'calendar' ? { purpose: 'calendar' as const } : {}),
      });
      setState({ phase: 'waiting', challenge });
    } catch (error) {
      setState({ phase: 'error', error: (error as Error).message });
    }
  }, [clientId, clientSecret, needsSecret, provider, purpose, startEmailSignIn, tenant]);

  const cancel = useCallback(() => {
    if (state.phase === 'waiting') void cancelEmailSignIn(state.challenge.sessionId);
    setState({ phase: 'idle' });
  }, [cancelEmailSignIn, state]);

  // Poll while a sign-in is outstanding; stop as soon as it settles.
  useEffect(() => {
    if (state.phase !== 'waiting') return;

    const { challenge } = state;
    const interval = Math.max(challenge.intervalSeconds, 2) * 1000;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (cancelled) return;
      const result = await pollEmailSignIn(provider, challenge.sessionId);
      if (cancelled) return;

      if (result.status === 'complete') {
        setState({ phase: 'complete', ...defined('email', result.account?.email) });
        onSignedIn({ sessionId: challenge.sessionId, ...defined('email', result.account?.email) });
        return;
      }
      if (result.status === 'pending' || result.status === 'slow_down') {
        timer = setTimeout(() => void tick(), interval);
        return;
      }
      setState({ phase: 'error', error: result.error ?? 'Sign-in did not complete.' });
    };

    timer = setTimeout(() => void tick(), interval);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [onSignedIn, pollEmailSignIn, provider, state]);

  if (state.phase === 'complete') {
    const email = state.email ?? signedInEmail;
    return (
      <div className="space-y-2">
        <div className="p-3 rounded text-xs bg-green-900/20 text-green-400 flex items-center gap-2">
          <CheckCircle size={14} className="shrink-0" />
          Signed in{email ? ` as ${email}` : ''}. Tokens stay on the server.
        </div>
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
          onClick={() => {
            onSignOut();
            setState({ phase: 'idle' });
          }}
        >
          Use a different account
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Application (client) ID">
          <Input
            placeholder="00000000-0000-0000-0000-000000000000"
            value={clientId}
            disabled={disabled || state.phase === 'waiting'}
            onChange={(event) => onClientIdChange(event.target.value)}
            data-testid={`${testIdPrefix}-client-id`}
          />
        </Field>
        {needsSecret && (
          <Field label="Client secret">
            <Input
              placeholder="From the same Google Cloud client"
              value={clientSecret}
              disabled={disabled || state.phase === 'waiting'}
              onChange={(event) => onClientSecretChange(event.target.value)}
              data-testid={`${testIdPrefix}-client-secret`}
            />
          </Field>
        )}
        <Field label="Account type">
          <Select
            value={tenant}
            disabled={disabled || state.phase === 'waiting'}
            onChange={(event) => onTenantChange(event.target.value as EmailOAuthTenant)}
          >
            <option value="common">Work + personal</option>
            <option value="organizations">Work or school only</option>
            <option value="consumers">Personal only</option>
          </Select>
        </Field>
      </div>

      <div className="flex items-start gap-2 text-[11px] text-[var(--text-3)]">
        <Info size={12} className="mt-[2px] shrink-0" />
        <span>{PROVIDER_HELP[provider]}</span>
      </div>

      {state.phase === 'waiting' && (
        <div className="p-3 rounded text-xs bg-[var(--bg-3)] space-y-2">
          <div>
            Enter the code <strong data-testid={`${testIdPrefix}-user-code`}>{state.challenge.userCode}</strong> at{' '}
            {state.challenge.verificationUri ? (
              <a className="underline" href={state.challenge.verificationUri} target="_blank" rel="noreferrer">
                {state.challenge.verificationUri}
                <ExternalLink size={11} className="inline ml-1" />
              </a>
            ) : (
              `the ${EMAIL_OAUTH_PROVIDER_LABELS[provider]} sign-in page`
            )}
          </div>
          <div className="flex items-center gap-2 text-[var(--text-3)]">
            <Loader2 size={12} className="spin" />
            Waiting for you to approve the sign-in…
          </div>
        </div>
      )}

      {state.phase === 'error' && (
        <div className="p-3 rounded text-xs bg-red-900/20 text-red-400 flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          {state.error}
        </div>
      )}

      {state.phase === 'waiting' ? (
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-3 text-xs font-semibold text-[var(--text-0)] transition-colors"
          onClick={cancel}
        >
          Cancel sign-in
        </button>
      ) : (
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
          disabled={disabled || state.phase === 'starting' || !clientId.trim() || (needsSecret && !clientSecret.trim())}
          onClick={() => void begin()}
          data-testid={`${testIdPrefix}-sign-in`}
        >
          {state.phase === 'starting' ? 'Starting…' : `Sign in with ${EMAIL_OAUTH_PROVIDER_LABELS[provider]}`}
        </button>
      )}
    </div>
  );
}
