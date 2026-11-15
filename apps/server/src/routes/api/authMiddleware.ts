import type { NextFunction, Request, Response } from 'express';
import type { ApiTokenScope, Role } from '@lofiaistudio/shared';
import { touchSession } from '../../services/auth/sessions.js';
import { scopeAllows, touchApiToken } from '../../services/auth/apiTokens.js';
import { resolveBearerCredential, type ResolvedCredential } from '../../services/auth/credentials.js';
import { isAuthEnabled } from '../../services/auth/state.js';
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
  /** Resolved once by `enforceApiTokenScope`, so `requireAuth` does not look the token up twice. */
  credential?: ResolvedCredential;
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

/**
 * Enforce an API token's scope on **every** `/api` route.
 *
 * `requireAuth` enforces scope where it is mounted, but the collection routes (tasks, agents,
 * workflows, projects…) deliberately do not require authentication — they are usable on a
 * loopback, single-user install. A `read` token could therefore write to them, which contradicts
 * the one promise a scope makes, and it mattered more once the same tokens are handed to phones.
 *
 * This runs on the whole API mount, immediately after the transport gate:
 * - a session, or the launcher token, is untouched (neither is scoped);
 * - an API token without `write` cannot make a mutating request anywhere;
 * - the resolved credential is left on the request so `requireAuth` does not look it up twice.
 */
export function enforceApiTokenScope(req: Request, res: Response, next: NextFunction): void {
  const token = bearerTokenFrom(req);
  const credential = resolveBearerCredential(token);
  if (credential) (req as AuthenticatedRequest).credential = credential;

  if (credential?.kind === 'apiToken' && !scopeAllows(credential.apiToken.scopes, req.method)) {
    fail(res, `This API token is read-only (scopes: ${credential.apiToken.scopes.join(', ')}).`, 403);
    return;
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = bearerTokenFrom(req);
  const credential = (req as AuthenticatedRequest).credential ?? resolveBearerCredential(token);
  if (!token || !credential) {
    fail(res, 'Authentication required', 401);
    return;
  }
  const user = userRepository.list().find((u) => u.id === credential.userId && u.status === 'active');
  if (!user) {
    fail(res, 'Account not found or disabled', 401);
    return;
  }

  if (credential.kind === 'apiToken') {
    const { apiToken } = credential;
    if (!scopeAllows(apiToken.scopes, req.method)) {
      fail(res, `This API token is read-only (scopes: ${apiToken.scopes.join(', ')})`, 403);
      return;
    }
    (req as AuthenticatedRequest).apiToken = { id: apiToken.id, scopes: [...apiToken.scopes] };
    touchApiToken(apiToken);
  } else {
    touchSession(credential.session.id);
  }

  (req as AuthenticatedRequest).user = user;
  (req as AuthenticatedRequest).sessionToken = token;
  next();
}

/**
 * Auth gate that applies **only once accounts exist**.
 *
 * The mobile routes install a device credential for the caller's own account, which is
 * meaningless on an install with no accounts — so they authenticate when the app is enforcing
 * auth and answer a plain 400 explaining the prerequisite when it is not. Contrast
 * `requireAdminWhenEnforced` below, which gates admin surfaces.
 */
export function requireAuthWhenEnforced(req: Request, res: Response, next: NextFunction): void {
  if (!isAuthEnabled()) {
    next();
    return;
  }
  requireAuth(req, res, next);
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

/**
 * The admin gate for the account/role/policy surfaces, which only applies once
 * accounts exist.
 *
 * Auth is opt-in (`docs/context/auth.md`): a single-user install runs open, and the
 * first `POST /api/auth/register` flips `settings.auth.enabled` on. That flip is a
 * **runtime** state change, so the gate has to be read per request — mounting
 * `requireAuth` at boot only when the flag happened to be set meant a fresh install
 * kept `/users`, `/organizations`, `/roles` and `/security` open for the rest of the
 * process, which is S-4 in `docs/refactor/16-security-audit.md`.
 *
 * Order matters: `requireRole` reads what `requireAuth` attaches, so the two run in
 * sequence and the role check is passed as `requireAuth`'s continuation.
 */
export function requireAdminWhenEnforced(req: Request, res: Response, next: NextFunction): void {
  if (!isAuthEnabled()) {
    next();
    return;
  }
  // `requireAuth` writes its own 401 and never calls through on failure, so a successful
  // continuation means the caller holds a valid session — no error arm to carry.
  requireAuth(req, res, () => {
    requireRole('owner', 'admin')(req, res, next);
  });
}
