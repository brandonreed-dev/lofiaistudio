// ============================================
// Account policy shared by the server and the sign-in UI
// ============================================
//
// The sign-in form's hint, its `minLength`, and the server's guard were three
// independent literals. They live here now, so raising the minimum is one edit
// and the form cannot promise something the server refuses.

/** Minimum length of a local account password. */
export const MIN_PASSWORD_LENGTH = 8;

/** A readable reason a password is unacceptable, or `undefined` when it is fine. */
export function passwordProblem(password: unknown): string | undefined {
  if (typeof password !== 'string' || password.length === 0) return 'A password is required';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  return undefined;
}

/** A readable reason an email address is unacceptable, or `undefined` when it is fine. */
export function emailProblem(email: unknown): string | undefined {
  if (typeof email !== 'string' || !email.trim()) return 'A valid email address is required';
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? undefined : 'A valid email address is required';
}
