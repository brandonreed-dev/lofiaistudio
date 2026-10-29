import { Router, type Request, type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type {
  AuthResponse,
  AuthStatus,
  ChangePasswordRequest,
  ConfirmPasswordResetRequest,
  LoginRequest,
  RegisterRequest,
  RequestPasswordResetRequest,
  User,
} from '@lofiaistudio/shared';
import { emailDomainAllowed, inviteExpired, passwordProblem } from '@lofiaistudio/shared';
import { hashPassword, verifyPassword } from '../../services/auth/index.js';
import { createSession, getSessionByToken, revokeAllSessions, revokeSession } from '../../services/auth/index.js';
import { getSecurityPolicy, isAuthEnabled, setAuthEnabled } from '../../services/auth/index.js';
import { MIN_RESET_PASSWORD_LENGTH, confirmPasswordReset, requestPasswordReset } from '../../services/auth/index.js';
import { createLogger } from '../../services/logger.js';
import { bearerTokenFrom, requireAuth, type AuthenticatedRequest } from './authMiddleware.js';
import { userRepository, type StoredUser } from '../../services/repositories/index.js';
import { authRateLimit } from '../../services/rateLimit.js';
import { createApiRouteHelpers, fail, respond } from './context.js';

/**
 * Accounts & auth routes.
 *
 * Every rule the Security tab edits is enforced here, so the panel's settings are
 * real rather than stored intentions:
 *
 * | Setting | Enforced at |
 * | --- | --- |
 * | `passwordMinLength`, `passwordRequireMix` | register, password change |
 * | `sessionTtlDays` | `createSession` (see `services/auth/sessions.ts`) |
 * | `lockoutAttempts`, `lockoutMinutes` | login |
 * | `inviteExpiryDays` | the duplicate-address message below |
 * | `allowedEmailDomains` | register |
 *
 * It also writes the audit rows the Users panel's Audit log reads — sign-ins,
 * failures, blocks, registrations and password changes. The password is never
 * recorded, in any form (pinned by a test).
 */

/**
 * Strip credentials before a user leaves the server.
 *
 * Destructuring rather than an allowlist: the type says what is public, so a new
 * credential field on `StoredUser` cannot silently start being serialized.
 */
export function toPublicUser(user: StoredUser): User {
  const { passwordHash: _passwordHash, ...publicUser } = user;
  return publicUser;
}

function now(): string {
  return new Date().toISOString();
}

const log = createLogger('auth');

/** Minutes remaining on a lock, rounded up, with a floor of one. */
function minutesUntil(iso: string): number {
  return Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 60_000));
}

export function createAuthRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  // GET /api/auth/status — auth config + whether registration is open.
  router.get('/status', (_req, res) => {
    const users = userRepository.list();
    const enabled = isAuthEnabled();
    const policy = getSecurityPolicy();
    const status: AuthStatus = {
      enabled,
      hasUsers: users.length > 0,
      registrationOpen: !enabled || users.length === 0,
      // The forms hint and validate with the same numbers the guards below use.
      passwordMinLength: policy.passwordMinLength,
      passwordRequireMix: policy.passwordRequireMix,
    };
    respond(res, status);
  });

  // POST /api/auth/register — bootstrap owner on empty installs, otherwise
  // requires an owner/admin session so strangers can't create accounts.
  router.post('/register', authRateLimit(), (req: Request, res: Response) => {
    try {
      const { name, email, password } = (req.body ?? {}) as Partial<RegisterRequest>;
      const users = userRepository.list();
      const enabled = isAuthEnabled();

      if (enabled && users.length > 0) {
        const token = bearerTokenFrom(req);
        const session = token ? getSessionByToken(token) : undefined;
        const actor = session ? users.find((u) => u.id === session.userId && u.status === 'active') : undefined;
        if (!actor || (actor.role !== 'owner' && actor.role !== 'admin')) {
          return fail(res, 'Registration is closed. Ask an owner or admin to create your account.', 403);
        }
      }

      const normalizedEmail = String(email ?? '')
        .trim()
        .toLowerCase();
      if (!normalizedEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedEmail)) {
        return fail(res, 'A valid email address is required', 400);
      }
      const displayName = String(name ?? '').trim();
      if (!displayName) return fail(res, 'A name is required', 400);

      const policy = getSecurityPolicy();
      // The same validator the sign-in form runs, so the hint and the guard
      // cannot disagree — and so a policy change is one edit, not three.
      const passwordIssue = passwordProblem(password, policy);
      if (passwordIssue) return fail(res, passwordIssue, 400);

      if (!emailDomainAllowed(normalizedEmail, policy)) {
        return fail(
          res,
          `Registration is limited to ${policy.allowedEmailDomains.join(', ')}. Ask an owner to create your account.`,
          403,
        );
      }

      // An invited row already occupies the address. The message names which
      // kind of invitation it is, because the two need different actions from
      // whoever is looking at the screen — and this is the one place the stored
      // expiry is read.
      const existing = users.find((u) => u.email.toLowerCase() === normalizedEmail);
      if (existing) {
        if (existing.status === 'invited') {
          const lapsed = inviteExpired(existing.inviteExpiresAt);
          return fail(
            res,
            lapsed
              ? 'That address has an expired invitation. Ask an owner to invite it again.'
              : 'That address has a pending invitation. Ask an owner to extend it, or remove it and register again.',
            409,
          );
        }
        return fail(res, 'An account with that email already exists', 409);
      }

      const isFirstAccount = users.length === 0;
      const user: StoredUser = {
        id: uuidv4(),
        email: normalizedEmail,
        name: displayName,
        role: isFirstAccount ? 'owner' : 'member',
        status: 'active',
        provider: 'local',
        hasPassword: true,
        passwordHash: hashPassword(String(password)),
        createdAt: now(),
        updatedAt: now(),
      };
      userRepository.add(user);

      // Registering the first account flips the app into auth-enforced mode.
      if (!enabled) setAuthEnabled(true);

      const created = createSession(user.id);
      const response: AuthResponse = { user: toPublicUser(user), token: created.token };
      helpers.addActivity({
        type: 'auth.register',
        title: 'Account created',
        message: `${user.name} (${user.email}) registered as ${user.role}.`,
        tone: 'green',
        status: 'success',
        entityType: 'users',
        entityId: user.id,
        userId: user.id,
      });
      return respond(res, response, 201);
    } catch (error) {
      return fail(res, error instanceof Error ? error.message : 'Registration failed');
    }
  });

  /**
   * POST /api/auth/login
   *
   * The lock-out is **per account** and applies only when the policy asks for it
   * (`lockoutAttempts > 0`, off by default): a local single-user app that can
   * lock its own owner out is a worse failure than an unlimited guessing oracle,
   * which is what the IP rate limiter already bounds.
   *
   * A locked account is refused *before* the password is verified, so the answer
   * does not depend on whether the password was right. An unknown address cannot
   * be counted (there is no row), so it is left to the rate limiter.
   */
  router.post('/login', authRateLimit(), (req: Request, res: Response) => {
    try {
      const { email, password } = (req.body ?? {}) as Partial<LoginRequest>;
      const normalizedEmail = String(email ?? '')
        .trim()
        .toLowerCase();
      const user = userRepository
        .list()
        .find((u) => u.email.toLowerCase() === normalizedEmail && u.status !== 'disabled');

      const policy = getSecurityPolicy();

      if (user?.lockedUntil && Date.parse(user.lockedUntil) > Date.now()) {
        const remaining = minutesUntil(user.lockedUntil);
        helpers.addActivity({
          type: 'auth.login.blocked',
          title: 'Sign-in blocked',
          message: `${user.email} is locked out for another ${remaining} minute${remaining === 1 ? '' : 's'}.`,
          tone: 'red',
          status: 'warning',
          entityType: 'users',
          entityId: user.id,
        });
        return fail(res, `This account is locked for another ${remaining} minute${remaining === 1 ? '' : 's'}.`, 429);
      }

      if (!user || !user.hasPassword || !user.passwordHash) {
        helpers.addActivity({
          type: 'auth.login.failed',
          title: 'Failed sign-in',
          message: normalizedEmail ? `No account matched ${normalizedEmail}.` : 'No address was supplied.',
          tone: 'amber',
          status: 'warning',
        });
        return fail(res, 'Invalid email or password', 401);
      }

      if (!verifyPassword(String(password ?? ''), user.passwordHash)) {
        const attempts = (user.failedLoginAttempts ?? 0) + 1;
        const locking = policy.lockoutAttempts > 0 && attempts >= policy.lockoutAttempts;
        const lockedUntil = locking ? new Date(Date.now() + policy.lockoutMinutes * 60_000).toISOString() : undefined;

        userRepository.update(user.id, {
          // The counter resets when the lock is set, so the account is usable
          // again the moment the window passes.
          failedLoginAttempts: locking ? 0 : attempts,
          ...(lockedUntil ? { lockedUntil } : {}),
          updatedAt: now(),
        });

        helpers.addActivity({
          type: 'auth.login.failed',
          title: 'Failed sign-in',
          message: locking
            ? `${user.email} was locked for ${policy.lockoutMinutes} minutes after ${attempts} failed attempts.`
            : `Wrong password for ${user.email} (attempt ${attempts}).`,
          tone: 'amber',
          status: 'warning',
          entityType: 'users',
          entityId: user.id,
        });
        return fail(res, 'Invalid email or password', 401);
      }

      userRepository.update(user.id, {
        lastActive: now(),
        updatedAt: now(),
        // A successful sign-in clears the lock-out state. An explicit
        // `undefined` is what clears it — a key left out of the patch would come
        // straight back from the stored row (the merge is a spread).
        failedLoginAttempts: 0,
        lockedUntil: undefined,
      });
      const created = createSession(user.id);
      const response: AuthResponse = { user: toPublicUser(user), token: created.token };
      helpers.addActivity({
        type: 'auth.login.succeeded',
        title: 'Signed in',
        message: `${user.name} (${user.email}) signed in.`,
        tone: 'cyan',
        status: 'success',
        entityType: 'users',
        entityId: user.id,
        userId: user.id,
      });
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
    const user = (req as AuthenticatedRequest).user;
    if (user) {
      helpers.addActivity({
        type: 'auth.logout',
        title: 'Signed out',
        message: `${user.name} (${user.email}) signed out.`,
        tone: 'neutral',
        status: 'info',
        entityType: 'users',
        entityId: user.id,
        userId: user.id,
      });
    }
    respond(res, { ok: true });
  });

  // GET /api/auth/me — current session user (used on app boot).
  router.get('/me', requireAuth, (req: Request, res: Response) => {
    const user = (req as AuthenticatedRequest).user!;
    respond(res, toPublicUser(user));
  });

  // POST /api/auth/password/reset/request — mail a single-use reset code.
  //
  // The response is identical for every address: whether the account exists, is disabled, has no
  // password, or the mail failed is recorded in the server log and nowhere else. That is what stops
  // this endpoint being an account oracle.
  router.post('/password/reset/request', authRateLimit(), async (req: Request, res: Response) => {
    try {
      const { email } = (req.body ?? {}) as Partial<RequestPasswordResetRequest>;
      const outcome = await requestPasswordReset(String(email ?? ''));
      if (outcome.reason !== 'sent') {
        log.info(`Password reset not mailed for '${String(email ?? '')}': ${outcome.reason}`);
      }
      respond(res, { ok: true });
    } catch (error) {
      // Even a thrown error must not distinguish one address from another.
      log.warn(`Password reset request failed: ${error instanceof Error ? error.message : String(error)}`);
      respond(res, { ok: true });
    }
  });

  // POST /api/auth/password/reset/confirm — spend the code, set the password, sign everything out.
  router.post('/password/reset/confirm', authRateLimit(), (req: Request, res: Response) => {
    try {
      const { token, newPassword } = (req.body ?? {}) as Partial<ConfirmPasswordResetRequest>;
      const passwordIssue = passwordProblem(newPassword, getSecurityPolicy());
      if (passwordIssue) return fail(res, passwordIssue.replace('Password', 'New password'), 400);

      const result = confirmPasswordReset({ token: String(token ?? ''), newPassword: String(newPassword ?? '') });
      if (!result.ok) {
        // Unknown, expired and already-used share one message: telling them apart would let a
        // caller test whether a token was ever issued.
        const message =
          result.reason === 'weak-password'
            ? `Password must be at least ${MIN_RESET_PASSWORD_LENGTH} characters`
            : 'This reset code is invalid or has expired';
        return fail(res, message, 400);
      }

      const user = userRepository.list().find((candidate) => candidate.id === result.userId);
      helpers.addActivity({
        type: 'auth.password.reset',
        title: 'Password reset',
        message:
          `${user?.name ?? 'An account'} reset their password by email; ` +
          `${result.sessionsRevoked} session${result.sessionsRevoked === 1 ? '' : 's'} and ` +
          `${result.tokensRevoked} API token${result.tokensRevoked === 1 ? '' : 's'} revoked.`,
        tone: 'purple',
        status: 'warning',
        entityType: 'users',
        ...(result.userId ? { entityId: result.userId, userId: result.userId } : {}),
      });
      respond(res, { ok: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Password reset failed');
    }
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
      const passwordIssue = passwordProblem(newPassword, getSecurityPolicy());
      if (passwordIssue) return fail(res, passwordIssue.replace('Password', 'New password'), 400);
      userRepository.update(user.id, {
        passwordHash: hashPassword(String(newPassword)),
        hasPassword: true,
        updatedAt: now(),
      });
      const revoked = revokeAllSessions(user.id);
      helpers.addActivity({
        type: 'auth.password.changed',
        title: 'Password changed',
        message: `${user.name} changed their password; ${revoked} session${revoked === 1 ? '' : 's'} revoked.`,
        tone: 'purple',
        status: 'info',
        entityType: 'users',
        entityId: user.id,
        userId: user.id,
      });
      respond(res, { ok: true });
    } catch (error) {
      fail(res, error instanceof Error ? error.message : 'Password change failed');
    }
  });

  return router;
}
