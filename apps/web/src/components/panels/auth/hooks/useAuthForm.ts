import { useCallback, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';
import { credentialsProblem, effectiveMode, policyFromStatus } from '../authHelpers';
import type { AuthCredentials, AuthMode } from '../types';

/**
 * The sign-in / registration form controller.
 *
 * Owns the form fields and the submit path so `AuthPage` stays a thin
 * orchestrator. The cross-component state (the session and the auth status)
 * lives in `authStore`; everything here is local to one form.
 */
export function useAuthForm(options: { initialMode?: AuthMode; initialEmail?: string } = {}) {
  const navigate = useNavigate();
  const { status, error, login, register } = useAuthStore();

  const [mode, setMode] = useState<AuthMode>(options.initialMode ?? 'register');
  const [credentials, setCredentials] = useState<AuthCredentials>({
    name: '',
    email: options.initialEmail ?? '',
    password: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const registrationOpen = status?.registrationOpen ?? false;
  const shownMode = effectiveMode(mode, registrationOpen);
  // The policy the server is enforcing, so the form hints and validates with the
  // same numbers the guards do.
  const policy = policyFromStatus(status);

  const setField = useCallback((field: keyof AuthCredentials, value: string) => {
    setCredentials((previous) => ({ ...previous, [field]: value }));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    // The browser's `required`/`minLength` already cover the obvious cases; this
    // keeps the rule in one tested place for the paths they do not (a programmatic
    // submit, or a browser that skips native validation).
    if (credentialsProblem(shownMode, credentials, policy)) return;

    setSubmitting(true);
    try {
      if (shownMode === 'register') {
        await register(credentials.name.trim(), credentials.email.trim(), credentials.password);
      } else {
        await login(credentials.email.trim(), credentials.password);
      }
      navigate('/dashboard', { replace: true });
    } catch {
      // Error is surfaced from the store.
    } finally {
      setSubmitting(false);
    }
  };

  return {
    mode: shownMode,
    /** The mode the user asked for — `setMode` is hidden when registration is closed. */
    requestedMode: mode,
    setMode,
    credentials,
    setField,
    error,
    submitting,
    submit,
    registrationOpen,
    policy,
  };
}
