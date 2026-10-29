import type { NextFunction, Request, Response } from 'express';
import type { ApiTokenScope, Role } from '@lofiaistudio/shared';
import { getSessionByToken, touchSession } from '../../services/auth/sessions.js';
import { getApiTokenByToken, scopeAllows, touchApiToken } from '../../services/auth/apiTokens.js';
import { userRepository, type StoredUser } from '../../services/repositories/index.js';
import { fail } from './context.js';

/**
 * Express auth middleware. Attaches the resolved `user` (and the raw session
 * token, used for logout webhook-style calls) to the request when valid.
 *
 * Two credentials are accepted:
 *
 * - a **session token** (from sign-in), which is what the UI sends; and
 * - a **personal API token** (`lofi_…`), minted in the Users panel, which is what a script sends.
 *
 * The `lofi_` prefix is what tells them apart, so a token never costs a session lookup. A token
 * carries scopes: `read` refuses anything that is not a safe method, at this one choke point rather
 * than in every route, and `write` behaves like a session.
 */

export interface AuthenticatedRequest extends Request {
  user?: StoredUser;
  sessionToken?: string;
  /** Set when the caller authenticated with an API token rather than a session. */
  apiToken?: { id: string; scopes: ApiTokenScope[] };
}

export function bearerTokenFrom(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  const [scheme, ...rest] = header.split(' ');
  const token = rest.join(' ').trim();
  if (!token || !scheme || scheme.toLowerCase() !== 'bearer') return undefined;
  return token;
}

/** Generic unpack of Express's typed `res.locals`-style overloads are avoided
 *  by colocating the error envelope helpers here. */

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = bearerTokenFrom(req);
  const session = token ? getSessionByToken(token) : undefined;
  const apiToken = token && !session ? getApiTokenByToken(token) : undefined;
  const userId = session?.userId ?? apiToken?.userId;
  if (!token || !userId) {
    fail(res, 'Authentication required', 401);
    return;
  }
  const user = userRepository.list().find((u) => u.id === userId && u.status === 'active');
  if (!user) {
    fail(res, 'Account not found or disabled', 401);
    return;
  }

  if (apiToken) {
    if (!scopeAllows(apiToken.scopes, req.method)) {
      fail(res, `This API token is read-only (scopes: ${apiToken.scopes.join(', ')})`, 403);
      return;
    }
    (req as AuthenticatedRequest).apiToken = { id: apiToken.id, scopes: [...apiToken.scopes] };
    touchApiToken(apiToken);
  } else if (session) {
    touchSession(session.id);
  }

  (req as AuthenticatedRequest).user = user;
  (req as AuthenticatedRequest).sessionToken = token;
  next();
}

/** Role gate — must run after `requireAuth`. */
export function requireRole(...allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authenticated = (req as AuthenticatedRequest).user;
    if (!authenticated) {
      fail(res, 'Authentication required', 401);
      return;
    }
    if (!allowed.includes(authenticated.role)) {
      fail(res, `Requires role: ${allowed.join(' or ')}`, 403);
      return;
    }
    next();
  };
}
