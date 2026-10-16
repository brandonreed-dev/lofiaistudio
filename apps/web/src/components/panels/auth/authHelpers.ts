import type { AuthStatus } from '@lofiaistudio/shared';
import { emailProblem, passwordProblem } from '@lofiaistudio/shared';
import type { AuthCredentials, AuthMode } from './types';

/**
 * Pure derivations for the sign-in page, so the rules are unit-testable and the
 * components only wire state into them (see `docs/panel-refactor-pattern.md`).
 */

/**
 * Whether a brand-new account may be created without an existing session.
 *
 * The server owns this: it is open on a fresh install (the first account
 * bootstraps the owner and flips sign-in on) and closed once accounts exist,
 * unless an owner or admin creates them.
 */
export function canRegister(status: AuthStatus | null | undefined): boolean {
  return status?.registrationOpen ?? false;
}

/**
 * The form the page actually shows.
 *
 * Registration is only offered while the server says it is open, so a closed
 * studio falls back to sign-in rather than rendering a form whose submit would
 * be refused with a 403.
 */
export function effectiveMode(mode: AuthMode, registrationOpen: boolean): AuthMode {
  return registrationOpen ? mode : 'login';
}

/**
 * The first problem with the entered credentials, or `undefined` when they are
 * usable. Mirrors the server's own checks (`authPolicy.ts` is the shared source
 * for both) so the form never promises something the server refuses.
 */
export function credentialsProblem(mode: AuthMode, credentials: AuthCredentials): string | undefined {
  if (mode === 'register' && !credentials.name.trim()) return 'A name is required';
  const emailIssue = emailProblem(credentials.email);
  if (emailIssue) return emailIssue;
  return passwordProblem(credentials.password);
}

/**
 * The title/subtitle the card shows for a mode.
 *
 * The first-run copy is deliberately explicit that creating the account turns
 * sign-in on — that is a side effect the user is about to cause, not a detail.
 */
export function modeCopy(mode: AuthMode, authEnabled: boolean): { title: string; subtitle: string } {
  if (mode === 'register') {
    return authEnabled
      ? { title: 'Create account', subtitle: 'Add another account to this Studio' }
      : { title: 'Create the first account', subtitle: 'This secures the Studio and turns sign-in on' };
  }
  return { title: 'Sign in', subtitle: 'Sign in to access your Studio' };
}
