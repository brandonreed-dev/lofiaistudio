import { Router, type Request, type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type {
  ApiResponse,
  AuthResponse,
  AuthStatus,
  ChangePasswordRequest,
  LoginRequest,
  RegisterRequest,
  User,
} from '@lofiaistudio/shared';
import { dbOperations } from '../../db/index.js';
import { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH } from '../../services/auth/index.js';
import { createSession, getSessionByToken, revokeAllSessions, revokeSession } from '../../services/auth/index.js';
import { isAuthEnabled, setAuthEnabled } from '../../services/auth/index.js';
import { bearerTokenFrom, requireAuth, type AuthenticatedRequest } from './authMiddleware.js';

const PUBLIC_USER_FIELDS = [
  'id', 'email', 'name', 'role', 'status', 'title', 'avatarUrl', 'hasPassword',
  'lastActive', 'provider', 'organizationId', 'createdAt', 'updatedAt',
] as const;

/** Strip auth internals (password hashes, etc.) before returning a user to a client. */
export function toPublicUser(user: User): User {
  const clean: Record<string, unknown> = {};
  for (const field of PUBLIC_USER_FIELDS) {
    const value = (user as unknown as Record<string, unknown>)[field];
    if (value !== undefined) clean[field] = value;
  }
  return clean as unknown as User;
}

function now(): string {
  return new Date().toISOString();
}

function fail(res: Response, message: string, status = 500) {
  return res.status(status).json({ success: false, error: message } satisfies ApiResponse<null>);
}

function respond<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ success: true, data } satisfies ApiResponse<T>);
}

export function createAuthRouter(): Router {
  const router = Router();

  // GET /api/auth/status — auth config + whether registration is open.
  router.get('/status', (_req, res) => {
    const users = dbOperations.getCollection<User>('users');
    const enabled = isAuthEnabled();
    const status: AuthStatus = {
      enabled,
      hasUsers: users.length > 0,
      registrationOpen: !enabled || users.length === 0,
    };
    respond(res, status);
  });

  // POST /api/auth/register — bootstrap owner on empty installs, otherwise
  // requires an owner/admin session so strangers can't create accounts.
  router.post('/register', (req: Request, res: Response) => {
    try {
      const { name, email, password } = (req.body ?? {}) as Partial<RegisterRequest>;
      const users = dbOperations.getCollection<User>('users');
      const enabled = isAuthEnabled();

      if (enabled && users.length > 0) {
        const token = bearerTokenFrom(req);
        const session = token ? getSessionByToken(token) : undefined;
        const actor = session
          ? users.find((u) => u.id === session.userId && u.status === 'active')
          : undefined;
        if (!actor || (actor.role !== 'owner' && actor.role !== 'admin')) {
          return fail(res, 'Registration is closed. Ask an owner or admin to create your account.', 403);
        }
      }

      const normalizedEmail = String(email ?? '').trim().toLowerCase();
      if (!normalizedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedEmail)) {
        return fail(res, 'A valid email address is required', 400);
      }
      const displayName = String(name ?? '').trim();
      if (!displayName) return fail(res, 'A name is required', 400);
      if (!password || typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return fail(res, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`, 400);
      }
      if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
        return fail(res, 'An account with that email already exists', 409);
      }

      const isFirstAccount = users.length === 0;
      const user: User = {
        id: uuidv4(),
        email: normalizedEmail,
        name: displayName,
        role: isFirstAccount ? 'owner' : 'member',
        status: 'active',
        provider: 'local',
        hasPassword: true,
        passwordHash: hashPassword(password),
        createdAt: now(),
        updatedAt: now(),
      };
      dbOperations.addToCollection<User>('users', user);

      // Registering the first account flips the app into auth-enforced mode.
      if (!enabled) setAuthEnabled(true);

      const created = createSession(user.id);
      const response: AuthResponse = { user: toPublicUser(user), token: created.token };
      return respond(res, response, 201);
    } catch (error) {
      return fail(res, error instanceof Error ? error.message : 'Registration failed');
    }
  });

  // POST /api/auth/login
  router.post('/login', (req: Request, res: Response) => {
    try {
      const { email, password } = (req.body ?? {}) as Partial<LoginRequest>;
      const normalizedEmail = String(email ?? '').trim().toLowerCase();
      const user = dbOperations
        .getCollection<User>('users')
        .find((u) => u.email.toLowerCase() === normalizedEmail && u.status !== 'disabled');
      if (!user || !user.hasPassword || !user.passwordHash) {
        return fail(res, 'Invalid email or password', 401);
      }
      if (!verifyPassword(String(password ?? ''), user.passwordHash)) {
        return fail(res, 'Invalid email or password', 401);
      }
      dbOperations.updateInCollection<User>('users', user.id, {
        lastActive: now(),
        updatedAt: now(),
      } as Partial<User>);
      const created = createSession(user.id);
      const response: AuthResponse = { user: toPublicUser(user), token: created.token };
      respond(res, response);
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Login failed');
    }
  });

  // POST /api/auth/logout — revoke the current bearer session.
  router.post('/logout', requireAuth, (req: Request, res: Response) => {
    const token = (req as AuthenticatedRequest).sessionToken;
    const session = token ? getSessionByToken(token) : undefined;
    if (session) revokeSession(session.id);
    respond(res, { ok: true });
  });

  // GET /api/auth/me — current session user (used on app boot).
  router.get('/me', requireAuth, (req: Request, res: Response) => {
    const user = (req as AuthenticatedRequest).user!;
    respond(res, toPublicUser(user));
  });

  // PUT /api/auth/password — verify current password, set a new one, revoke
  // all other sessions so a leaked token dies with the change.
  router.put('/password', requireAuth, (req: Request, res: Response) => {
    try {
      const { currentPassword, newPassword } = (req.body ?? {}) as Partial<ChangePasswordRequest>;
      const user = (req as AuthenticatedRequest).user!;
      if (!user.hasPassword || !user.passwordHash) {
        return fail(res, 'This account has no password set yet', 400);
      }
      if (!verifyPassword(String(currentPassword ?? ''), user.passwordHash)) {
        return fail(res, 'Current password is incorrect', 400);
      }
      if (!newPassword || typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
        return fail(res, `New password must be at least ${MIN_PASSWORD_LENGTH} characters`, 400);
      }
      dbOperations.updateInCollection<User>('users', user.id, {
        passwordHash: hashPassword(newPassword),
        hasPassword: true,
        updatedAt: now(),
      } as Partial<User>);
      revokeAllSessions(user.id);
      respond(res, { ok: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Password change failed');
    }
  });

  return router;
}