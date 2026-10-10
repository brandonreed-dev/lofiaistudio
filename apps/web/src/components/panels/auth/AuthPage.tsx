import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Loader2, LogIn, UserPlus } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';

/**
 * Sign-in / create-account page. Unauthenticated users land here whenever the
 * app is in auth-enforced mode; the first account on a fresh install bootstraps
 * the owner role and flips auth on.
 */
export function AuthPage() {
  const navigate = useNavigate();
  const { initialized, status, user, error, load, login, register } = useAuthStore();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!initialized) void load();
  }, [initialized, load]);

  // Already signed in — straight back to the dashboard.
  useEffect(() => {
    if (initialized && user) navigate('/dashboard', { replace: true });
  }, [initialized, user, navigate]);

  const canRegister = status?.registrationOpen ?? false;
  const effectiveMode = canRegister ? mode : 'login';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      if (effectiveMode === 'register') {
        await register(name.trim(), email.trim(), password);
      } else {
        await login(email.trim(), password);
      }
      navigate('/dashboard', { replace: true });
    } catch {
      // Error is surfaced from the store.
    } finally {
      setSubmitting(false);
    }
  };

  if (!initialized) {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg-1)]">
        <Loader2 className="animate-spin text-[var(--text-3)]" size={28} />
      </div>
    );
  }

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg-1)] p-6">
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors w-full max-w-[400px] p-0">
        <div className="flex items-start justify-between gap-2.5 border-b border-[var(--border)] px-6 py-5">
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent)] to-[var(--accent-2)] text-white shadow-[0_0_18px_-4px_var(--accent-glow)]">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5">
              <path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          <div className="mt-3">
            <div className="text-lg font-semibold">LoFi AI Studio</div>
            <div className="mt-1 text-xs text-[var(--text-2)]">
              {effectiveMode === 'register'
                ? 'Create the first account to secure this Studio'
                : 'Sign in to access your Studio'}
            </div>
          </div>
        </div>
        {renderForm({
          effectiveMode,
          mode,
          setMode,
          name,
          setName,
          email,
          setEmail,
          password,
          setPassword,
          error,
          submitting,
          submit,
          canRegister,
          status,
        })}
      </div>
    </div>
  );
  interface AuthFormProps {
    effectiveMode: 'login' | 'register';
    mode: 'login' | 'register';
    setMode: (mode: 'login' | 'register') => void;
    name: string;
    setName: (value: string) => void;
    email: string;
    setEmail: (value: string) => void;
    password: string;
    setPassword: (value: string) => void;
    error: string | null;
    submitting: boolean;
    submit: (event: FormEvent) => void;
    canRegister: boolean;
    status: { enabled: boolean } | null;
  }

  function renderForm(props: AuthFormProps) {
    const {
      effectiveMode,
      mode,
      setMode,
      name,
      setName,
      email,
      setEmail,
      password,
      setPassword,
      error,
      submitting,
      submit,
      canRegister,
      status,
    } = props;

    return (
      <form className="grid gap-3 p-6" onSubmit={submit}>
        {status && !status.enabled && (
          <div className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] justify-self-start">
            Local-first: sign-in is off until you create an account
          </div>
        )}

        {effectiveMode === 'register' && (
          <label className="grid gap-1">
            <span className="text-xs text-[var(--text-2)]">Name</span>
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ada Lovelace"
              autoComplete="name"
              required
            />
          </label>
        )}

        <label className="grid gap-1">
          <span className="text-xs text-[var(--text-2)]">Email</span>
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </label>

        <label className="grid gap-1">
          <span className="text-xs text-[var(--text-2)]">Password</span>
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoComplete={effectiveMode === 'register' ? 'new-password' : 'current-password'}
            minLength={8}
            required
          />
        </label>

        {error && (
          <div className="rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2.5 py-2 text-[13px] text-[var(--red)]">
            {error}
          </div>
        )}

        <button
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff] mt-1 justify-center"
          type="submit"
          disabled={submitting}
        >
          {submitting ? (
            <Loader2 className="animate-spin" size={14} />
          ) : effectiveMode === 'register' ? (
            <UserPlus size={14} />
          ) : (
            <LogIn size={14} />
          )}
          {effectiveMode === 'register' ? 'Create account' : 'Sign in'}
          {!submitting && <ArrowRight size={14} />}
        </button>

        {canRegister && (
          <button
            type="button"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] justify-center"
            onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
          >
            {mode === 'register' ? 'Already have an account? Sign in' : 'Create a new account'}
          </button>
        )}

        {!canRegister && (
          <div className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold mt-1 justify-self-center">
            Registration is closed — ask an owner or admin to create your account
          </div>
        )}
      </form>
    );
  }
}
