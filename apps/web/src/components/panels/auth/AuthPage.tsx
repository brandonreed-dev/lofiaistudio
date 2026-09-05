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
      <div className="orch-auth" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', background: 'var(--bg-1)' }}>
        <Loader2 className="animate-spin" size={28} style={{ color: 'var(--text-3)' }} />
      </div>
    );
  }

  return (
    <div className="orch-auth" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', background: 'var(--bg-1)', padding: 24 }}>
      <div className="orch-card" style={{ width: '100%', maxWidth: 400, padding: 0 }}>
        <div className="orch-card-header" style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
          <div className="orch-logo" style={{ width: 34, height: 34 }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ width: 20, height: 20 }}>
              <path d="M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
          </div>
          <div style={{ marginTop: 12 }}>
            <div className="orch-card-title" style={{ fontSize: 18 }}>LoFi AI Studio</div>
            <div className="orch-row-sub" style={{ marginTop: 4 }}>
              {effectiveMode === 'register'
                ? 'Create the first account to secure this Studio'
                : 'Sign in to access your Studio'}
            </div>
          </div>
        </div>
        {renderForm({ effectiveMode, mode, setMode, name, setName, email, setEmail, password, setPassword, error, submitting, submit, canRegister, status })}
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
    effectiveMode, mode, setMode, name, setName, email, setEmail, password,
    setPassword, error, submitting, submit, canRegister, status,
  } = props;

  return (
    <form className="orch-card-body" onSubmit={submit} style={{ padding: 24, display: 'grid', gap: 12 }}>
      {status && !status.enabled && (
        <div className="orch-chip blue" style={{ justifySelf: 'start' }}>
          Local-first: sign-in is off until you create an account
        </div>
      )}

      {effectiveMode === 'register' && (
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="orch-row-sub" style={{ fontSize: 12 }}>Name</span>
          <input
            className="orch-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ada Lovelace"
            autoComplete="name"
            required
          />
        </label>
      )}

      <label style={{ display: 'grid', gap: 4 }}>
        <span className="orch-row-sub" style={{ fontSize: 12 }}>Email</span>
        <input
          className="orch-input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          required
        />
      </label>

      <label style={{ display: 'grid', gap: 4 }}>
        <span className="orch-row-sub" style={{ fontSize: 12 }}>Password</span>
        <input
          className="orch-input"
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
        <div style={{ fontSize: 13, color: 'var(--red)', background: 'var(--bg-3)', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border-c)' }}>
          {error}
        </div>
      )}

      <button className="orch-btn primary" type="submit" disabled={submitting} style={{ marginTop: 4, justifyContent: 'center' }}>
        {submitting ? <Loader2 className="animate-spin" size={14} /> : effectiveMode === 'register' ? <UserPlus size={14} /> : <LogIn size={14} />}
        {effectiveMode === 'register' ? 'Create account' : 'Sign in'}
        {!submitting && <ArrowRight size={14} />}
      </button>

      {canRegister && (
        <button
          type="button"
          className="orch-btn ghost"
          onClick={() => setMode(mode === 'register' ? 'login' : 'register')}
          style={{ justifyContent: 'center' }}
        >
          {mode === 'register' ? 'Already have an account? Sign in' : 'Create a new account'}
        </button>
      )}

      {!canRegister && (
        <div className="orch-chip" style={{ justifySelf: 'center', marginTop: 4 }}>
          Registration is closed — ask an owner or admin to create your account
        </div>
      )}
    </form>
  );
}
}