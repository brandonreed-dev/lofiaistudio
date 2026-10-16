import { STORAGE_KEYS } from '@/stores/shared/storageKeys';

/**
 * The accounts this browser has signed in as.
 *
 * Remembered so the account menu's "Switch user" can offer the addresses instead
 * of asking for the email again — **only the address and display name are
 * stored, never a password or a token**. Switching still requires the password:
 * a session is a bearer token for exactly one user, so there is no honest
 * password-less switch, and pretending otherwise would be a security lie.
 *
 * Storage access mirrors `lib/authToken.ts` — sandboxed iframes, privacy modes
 * and some jsdom setups expose a non-functional `localStorage`, and the app must
 * keep working (with no remembered accounts) in all of them.
 */

export interface KnownAccount {
  email: string;
  name: string;
  /** ISO timestamp of the most recent sign-in, used to order the list. */
  lastUsedAt: string;
}

/** How many addresses are remembered before the oldest is dropped. */
export const MAX_KNOWN_ACCOUNTS = 5;

function storage(): Storage | null {
  try {
    const candidate = typeof window === 'undefined' ? null : window.localStorage;
    if (!candidate || typeof candidate.getItem !== 'function') return null;
    return candidate;
  } catch {
    return null;
  }
}

/**
 * Pure: the list an account should produce when remembered.
 *
 * The new entry wins (a name can change between sign-ins), the order is most
 * recent first, and the list is capped — so the menu never grows without bound.
 */
export function mergeKnownAccount(
  existing: readonly KnownAccount[],
  account: { email: string; name: string },
  now: string,
): KnownAccount[] {
  const email = account.email.trim().toLowerCase();
  if (!email) return [...existing];
  const rest = existing.filter((entry) => entry.email !== email);
  return [{ email, name: account.name, lastUsedAt: now }, ...rest].slice(0, MAX_KNOWN_ACCOUNTS);
}

/** Parse a stored blob, dropping anything that is not a well-formed entry. */
export function parseKnownAccounts(raw: string | null): KnownAccount[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is KnownAccount =>
          !!entry &&
          typeof entry === 'object' &&
          typeof (entry as KnownAccount).email === 'string' &&
          typeof (entry as KnownAccount).name === 'string' &&
          typeof (entry as KnownAccount).lastUsedAt === 'string',
      )
      .slice(0, MAX_KNOWN_ACCOUNTS);
  } catch {
    return [];
  }
}

export function readKnownAccounts(): KnownAccount[] {
  return parseKnownAccounts(storage()?.getItem(STORAGE_KEYS.auth.knownAccounts) ?? null);
}

/** Remember a successful sign-in and return the new list. */
export function rememberAccount(
  account: { email: string; name: string },
  now = new Date().toISOString(),
): KnownAccount[] {
  const next = mergeKnownAccount(readKnownAccounts(), account, now);
  try {
    storage()?.setItem(STORAGE_KEYS.auth.knownAccounts, JSON.stringify(next));
  } catch {
    // A full or unavailable store must not fail the sign-in that just succeeded.
  }
  return next;
}

export function clearKnownAccounts(): void {
  try {
    storage()?.removeItem(STORAGE_KEYS.auth.knownAccounts);
  } catch {
    // Ignore — see `storage()`.
  }
}
