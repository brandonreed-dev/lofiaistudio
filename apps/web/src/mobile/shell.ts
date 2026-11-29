/**
 * Whether this bundle is the Capacitor shell.
 *
 * A module flag rather than a Capacitor import, so ordinary panels can ask the question
 * without pulling `@capacitor/core` (or any native plugin) into the web bundle. The mobile
 * entry calls `markMobileShell()` once, before rendering; the web entry never does.
 */

let active = false;

/** Mark this bundle as the native shell. Called once by the mobile entry. */
export function markMobileShell(): void {
  active = true;
}

/** True when the UI is running inside the packaged app. */
export function isMobileShell(): boolean {
  return active;
}

/** Reset the flag. Tests only — the real shell never goes back to the web mode. */
export function resetMobileShellForTests(): void {
  active = false;
}

/**
 * The hash the shell should open on.
 *
 * With a stored Studio and a credential, a deep link is honoured. With no credential the
 * app must start at `/login` — including on a Studio that deliberately runs with auth
 * off, because the transport gate still requires a credential and the app would otherwise
 * render a dashboard whose every request is a 401. With no Studio, the connect screen is
 * showing and the hash does not matter.
 */
export function shellInitialHash(origin: string | null, token: string | null, currentHash: string): string {
  if (!origin || token) return currentHash;
  return currentHash.startsWith('#/login') ? currentHash : '#/login';
}
