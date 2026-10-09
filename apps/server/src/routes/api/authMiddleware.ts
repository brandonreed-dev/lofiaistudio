import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@lofiaistudio/shared';
import { getSessionByToken, touchSession } from '../../services/auth/sessions.js';
import { userRepository, type StoredUser } from '../../services/repositories/index.js';
import { fail } from './context.js';

/**
 * Express auth middleware. Attaches the resolved `user` (and the raw session
 * token, used for logout webhook-style calls) to the request when valid.
 */

export interface AuthenticatedRequest extends Request {
  user?: StoredUser;
  sessionToken?: string;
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
  if (!token || !session) {
    fail(res, 'Authentication required', 401);
    return;
  }
  const user = userRepository.list()
    .find((u) => u.id === session.userId && u.status === 'active');
  if (!user) {
    fail(res, 'Account not found or disabled', 401);
    return;
  }
  (req as AuthenticatedRequest).user = user;
  (req as AuthenticatedRequest).sessionToken = token;
  touchSession(session.id);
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
