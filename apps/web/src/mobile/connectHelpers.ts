import type { StudioProbe } from './probe';

/**
 * The words the connect screen prints, in one pure place.
 *
 * The product rule this encodes: the native app is a **client**, and the transport gate
 * accepts only a launch token (which a phone cannot have) or a session/`lofi_` token. So a
 * Studio with no account cannot be reached at all. Saying that before the user hits a 401
 * is the whole point of the connect screen.
 */

/** Why a pasted device token is unusable, or `null` when it is acceptable (or blank). */
export function tokenProblem(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('lofi_')) {
    return 'A paired device token starts with lofi_. Leave this blank to sign in with your Studio account.';
  }
  if (trimmed.length < 12) {
    return 'That token looks too short. Copy the whole value from Settings → Mobile access.';
  }
  return null;
}

/** Why the Studio cannot be connected to, or `null` when it can. */
export function connectProblem(probe: StudioProbe | null): string | null {
  if (!probe) return 'Test the connection first.';
  if (!probe.ok) return probe.error ?? 'The Studio did not answer.';
  if (!probe.status) return 'The Studio answered, but not with its auth status.';
  if (!probe.status.hasUsers) {
    return 'This Studio has no account yet. Create the owner account on the computer (Settings → Users), then connect this device.';
  }
  return null;
}

/** A one-line status for a Studio that answered. */
export function connectSummary(probe: StudioProbe | null): string | null {
  if (!probe?.ok || !probe.status?.hasUsers) return null;
  return probe.status.enabled
    ? `Connected to ${probe.origin}. Continue to sign in.`
    : `Connected to ${probe.origin}. Sign-in is not enforced on this Studio, so continue and sign in with your account.`;
}
