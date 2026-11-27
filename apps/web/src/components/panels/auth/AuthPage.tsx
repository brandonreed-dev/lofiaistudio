import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, UserRound } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { AuthCard } from './parts/AuthCard';
import { AuthForm } from './parts/AuthForm';
import { useAuthForm } from './hooks/useAuthForm';
import { canRegister, modeCopy } from './authHelpers';

/**
 * Sign-in / create-account page.
 *
 * Unauthenticated users land here whenever the app is in auth-enforced mode; the
 * first account on a fresh install bootstraps the owner role and flips auth on.
 * Two query parameters are supported:
 *
 *  - `?email=` prefills the address, which is how the account menu's "Switch
 *    user" hands the chosen account over;
 *  - `?switch=1` lists the accounts this browser has signed in as, so switching
 *    is a click plus the password rather than retyping the address.
 */
export function AuthPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { initialized, status, user, error, notice, knownAccounts, load, clearError, clearNotice } = useAuthStore();

  const prefillEmail = params.get('email') ?? '';
  const switching = params.get('switch') === '1';

  const form = useAuthForm({
    initialMode: canRegister(status) ? 'register' : 'login',
    initialEmail: prefillEmail,
  });

  useEffect(() => {
    if (!initialized) void load();
  }, [initialized, load]);

  // Already signed in — straight back to the dashboard.
  useEffect(() => {
    if (initialized && user) navigate('/dashboard', { replace: true });
  }, [initialized, user, navigate]);

  const authEnabled = status?.enabled ?? false;
  const needsSetup = status ? !status.hasUsers : false;
  const copy = modeCopy(form.mode, authEnabled);
  const accounts = switching ? knownAccounts : [];

  if (!initialized) {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg-1)]">
        <Loader2 className="animate-spin text-[var(--text-3)]" size={28} />
      </div>
    );
  }

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg-1)] p-6">
      <div className="w-full max-w-[400px]">
        <AuthCard title={copy.title} subtitle={copy.subtitle}>
          {notice && (
            <div className="mx-6 mt-4 rounded-md border border-[rgba(16,185,129,0.25)] bg-[rgba(16,185,129,0.1)] px-2.5 py-2 text-[13px] text-[var(--green)]">
              {notice}
            </div>
          )}

          {accounts.length > 0 && (
            <div className="border-b border-[var(--border-c)] p-3">
              <div className="px-1 pb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-3)]">
                Switch user
              </div>
              {accounts.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-[var(--bg-3)]"
                  onClick={() => {
                    form.setMode('login');
                    form.setField('email', account.email);
                    form.setField('password', '');
                    clearError();
                    clearNotice();
                  }}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#ec4899] to-[#f59e0b] text-[12px] font-bold text-white">
                    {account.name.trim().charAt(0).toUpperCase() || <UserRound size={13} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{account.name}</span>
                    <span className="block truncate text-[11.5px] text-[var(--text-2)]">{account.email}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {needsSetup && (
            <div className="mx-6 mt-4 rounded-md border border-[rgba(124,92,255,0.3)] bg-[rgba(124,92,255,0.1)] px-3 py-2 text-[12.5px] text-[var(--text-1)]">
              This is the first run. Create the owner account — it secures this Studio and turns sign-in on.
            </div>
          )}

          <AuthForm
            mode={form.mode}
            requestedMode={form.requestedMode}
            onModeChange={(next) => {
              form.setMode(next);
              clearError();
              clearNotice();
            }}
            credentials={form.credentials}
            onFieldChange={form.setField}
            error={error}
            submitting={form.submitting}
            onSubmit={form.submit}
            registrationOpen={form.registrationOpen}
            authEnabled={authEnabled}
            passwordMinLength={form.policy.passwordMinLength}
            passwordRequireMix={form.policy.passwordRequireMix}
          />
        </AuthCard>

        {/* With sign-in off and an owner already set up, `/login` is reachable by choice. */}
        {!authEnabled && !needsSetup && (
          <button
            type="button"
            className="mx-auto mt-3 flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-semibold text-[var(--text-2)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
            onClick={() => navigate('/dashboard')}
          >
            <ArrowLeft size={14} />
            Back to the Studio
          </button>
        )}
      </div>
    </div>
  );
}
