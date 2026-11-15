import type { ApiToken, UserSession } from '@lofiaistudio/shared';
import { getApiTokenByToken } from './apiTokens.js';
import { getSessionByToken } from './sessions.js';

/**
 * The two bearer credentials this server accepts, resolved in **one** place.
 *
 * Two gates ask "who is this?": `requireAuth` on every authenticated HTTP route, and the `/ws`
 * upgrade. They used to answer it separately — the HTTP gate accepted a session *or* a personal
 * API token, the socket gate only a session — which was invisible until a client arrived that
 * had neither a browser session nor a launcher token: a phone. Resolving here keeps the two
 * from disagreeing about which strings are credentials, so one surface cannot accept what the
 * other refuses.
 *
 * The `lofi_` prefix is not how the split is made — it is only what makes the second lookup
 * cheap — so this stays correct if a token format ever changes: a session is tried first, and a
 * token is tried only when no session matched.
 */
export type ResolvedCredential =
  { kind: 'session'; userId: string; session: UserSession } | { kind: 'apiToken'; userId: string; apiToken: ApiToken };

/** Resolve a raw bearer value, or `undefined` when it is neither credential. */
export function resolveBearerCredential(token: string | undefined | null): ResolvedCredential | undefined {
  if (!token) return undefined;

  const session = getSessionByToken(token);
  if (session) return { kind: 'session', userId: session.userId, session };

  const apiToken = getApiTokenByToken(token);
  if (apiToken) return { kind: 'apiToken', userId: apiToken.userId, apiToken };

  return undefined;
}
