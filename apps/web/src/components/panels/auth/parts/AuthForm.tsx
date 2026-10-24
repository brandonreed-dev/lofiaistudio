import type { FormEvent } from 'react';
import { ArrowRight, Loader2, LogIn, UserPlus } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { AuthCredentials, AuthMode } from '../types';

/**
 * The sign-in / create-account form.
 *
 * Presentational: the values and the submit handler come from `useAuthForm`, so
 * this component owns nothing but the markup (and the button's own busy state,
 * which is passed in).
 *
 * `passwordMinLength` and `passwordRequireMix` are the *served* policy, not the
 * shared defaults: an owner can raise the minimum in the Users panel, and this
 * form has to hint the number the server will actually enforce.
 */
export function AuthForm({
  mode,
  requestedMode,
  onModeChange,
  credentials,
  onFieldChange,
  error,
  submitting,
  onSubmit,
  registrationOpen,
  authEnabled,
  passwordMinLength,
  passwordRequireMix,
}: {
  mode: AuthMode;
  requestedMode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  credentials: AuthCredentials;
  onFieldChange: (field: keyof AuthCredentials, value: string) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent) => void;
  registrationOpen: boolean;
  authEnabled: boolean;
  passwordMinLength: number;
  passwordRequireMix: boolean;
}) {
  return (
    <form className="grid gap-3 p-6" onSubmit={onSubmit}>
      {!authEnabled && (
        <div className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(59,130,246,0.2)] bg-[rgba(59,130,246,0.12)] text-[var(--blue)] justify-self-start">
          Local-first: sign-in is off until you create an account
        </div>
      )}

      {mode === 'register' && (
        <label className="grid gap-1">
          <span className="text-xs text-[var(--text-2)]">Name</span>
          <Input
            value={credentials.name}
            onChange={(e) => onFieldChange('name', e.target.value)}
            placeholder="Ada Lovelace"
            autoComplete="name"
            required
          />
        </label>
      )}

      <label className="grid gap-1">
        <span className="text-xs text-[var(--text-2)]">Email</span>
        <Input
          type="email"
          value={credentials.email}
          onChange={(e) => onFieldChange('email', e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          required
        />
      </label>

      <label className="grid gap-1">
        <span className="text-xs text-[var(--text-2)]">Password</span>
        <Input
          type="password"
          value={credentials.password}
          onChange={(e) => onFieldChange('password', e.target.value)}
          placeholder={`At least ${passwordMinLength} characters`}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          minLength={passwordMinLength}
          required
        />
        {passwordRequireMix && (
          <span className="text-[11px] text-[var(--text-3)]">Include a letter, a number and a symbol</span>
        )}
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
        ) : mode === 'register' ? (
          <UserPlus size={14} />
        ) : (
          <LogIn size={14} />
        )}
        {mode === 'register' ? 'Create account' : 'Sign in'}
        {!submitting && <ArrowRight size={14} />}
      </button>

      {registrationOpen && (
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-3 text-[13px] font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)] justify-center"
          onClick={() => onModeChange(requestedMode === 'register' ? 'login' : 'register')}
        >
          {requestedMode === 'register' ? 'Already have an account? Sign in' : 'Create a new account'}
        </button>
      )}

      {!registrationOpen && (
        <div className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold mt-1 justify-self-center">
          Registration is closed — ask an owner or admin to create your account
        </div>
      )}
    </form>
  );
}
