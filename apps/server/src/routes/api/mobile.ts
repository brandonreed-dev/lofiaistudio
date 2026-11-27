import { Router } from 'express';
import type { Request, Response } from 'express';
import { networkInterfaces } from 'os';
import type { MobileHostInfo, MobilePairing } from '@lofiaistudio/shared';
import { DEFAULT_PORT } from '../../config.js';
import { createApiToken, listApiTokensForUser, revokeApiToken } from '../../services/auth/apiTokens.js';
import { isAuthEnabled } from '../../services/auth/state.js';
import { selfOrigin } from '../../services/selfOrigin.js';
import { lanModeEnabled } from '../../services/transportSecurity.js';
import { createApiRouteHelpers } from './context.js';
import { requireAuthWhenEnforced, type AuthenticatedRequest } from './authMiddleware.js';

/**
 * Mobile access routes.
 *
 * The Studio cannot run on a phone (see `docs/context/mobile.md`), so "mobile support" is a
 * **client** reaching this server over the LAN. That client has no launcher token — it holds a
 * credential the user holds — so this surface exists to answer the two questions the Settings
 * panel and the phone need:
 *
 * - `GET /api/mobile/host` — where a device can reach this Studio, and whether it can be paired
 *   at all (LAN off, no address, or no account each get their own sentence rather than a
 *   disabled button);
 * - `POST /api/mobile/pair` — mint a **device-labelled** `lofi_` token for the caller's own
 *   account, returned once. It is a normal personal API token, so it is revoked in the Users
 *   panel's Tokens list — one place owns tokens, and this route does not add a second.
 *
 * The plain-HTTP warning is not decoration: LAN mode leaves the token as the only boundary and
 * the link is unencrypted, which is why `reason` says so and why the panel repeats it.
 */

/** Every non-loopback IPv4 address this machine has, sorted for a stable list. */
export function lanAddresses(): string[] {
  const found: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) found.push(entry.address);
    }
  }
  return found.sort();
}

/** The port this process is listening on, resolved the same way self-calls are. */
function serverPort(): number {
  try {
    const parsed = Number(new URL(selfOrigin()).port);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
  } catch {
    return DEFAULT_PORT;
  }
}

/**
 * Where a device can reach this Studio, and why pairing may be unavailable.
 *
 * Pure, and exported, because the three refusals are the part users read: the bind, then the
 * network, then the account — each its own sentence, in the order the user has to fix them. A
 * `pairable: false` with no reason would be a disabled control that explains nothing, which is
 * the one thing this panel never ships.
 */
export function describeMobileHost(input: {
  lanMode: boolean;
  port: number;
  addresses: string[];
  authEnabled: boolean;
}): MobileHostInfo {
  const urls = input.addresses.map((address) => `http://${address}:${input.port}`);

  const reason = !input.lanMode
    ? 'LAN access is off. Start the Studio with LOFIAISTUDIO_LAN=1 to reach it from a phone — only on a network you trust, because the link is plain HTTP.'
    : input.addresses.length === 0
      ? 'No LAN address was found, so a device on this network has nothing to connect to.'
      : !input.authEnabled
        ? 'Create an account first: a paired device signs in as a user, so there has to be one.'
        : undefined;

  return {
    lanMode: input.lanMode,
    port: input.port,
    addresses: input.addresses,
    urls,
    pairable: reason === undefined,
    ...(reason ? { reason } : {}),
  };
}

/** The live answer: this process's bind, addresses, port and account state. */
export function mobileHostInfo(): MobileHostInfo {
  return describeMobileHost({
    lanMode: lanModeEnabled(),
    port: serverPort(),
    addresses: lanAddresses(),
    authEnabled: isAuthEnabled(),
  });
}

export function createMobileRouter(): Router {
  const router = Router();
  const helpers = createApiRouteHelpers(router);

  router.get('/host', requireAuthWhenEnforced, (_req: Request, res: Response) => {
    helpers.respond(res, mobileHostInfo());
  });

  router.post('/pair', requireAuthWhenEnforced, (req: Request, res: Response) => {
    try {
      const host = mobileHostInfo();
      const user = (req as AuthenticatedRequest).user;
      if (!user) {
        // Either accounts are off or the caller is not signed in; `host.reason` already says
        // which of those this Studio needs, so the sentence is not invented twice.
        return helpers.fail(res, host.reason ?? 'Pairing needs a signed-in account on this Studio.', 400);
      }
      if (!host.pairable) {
        return helpers.fail(res, host.reason ?? 'This Studio cannot be paired right now.', 400);
      }

      const requested = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const label = (requested || 'Mobile device').slice(0, 60);
      const created = createApiToken({ userId: user.id, name: label, scopes: ['read', 'write'], kind: 'mobile' });

      helpers.addActivity({
        type: 'mobile.device.paired',
        title: 'Device paired for mobile access',
        // The token, and its hash, never reach the activity feed — same rule as the Users panel.
        message: `${user.name} paired "${label}" for mobile access (${host.urls[0] ?? 'no LAN address'}).`,
        tone: 'cyan',
        status: 'info',
        entityType: 'users',
        entityId: user.id,
      });

      const pairing: MobilePairing = { token: created.token, label, host };
      return helpers.respond(res, pairing, 201);
    } catch (error) {
      return helpers.fail(res, error);
    }
  });

  /**
   * The devices this account has paired.
   *
   * A pairing used to exist only in the card's local state, so a refresh or a server restart made
   * the device disappear from the UI even though its token was still live. The token is a normal
   * personal API token; this read lists the ones the pairing flow minted.
   */
  router.get('/devices', requireAuthWhenEnforced, (req: Request, res: Response) => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return helpers.fail(res, 'Sign in to list paired devices.', 400);
    return helpers.respond(
      res,
      listApiTokensForUser(user.id).filter((token) => token.kind === 'mobile'),
    );
  });

  router.delete('/devices/:id', requireAuthWhenEnforced, (req: Request, res: Response) => {
    const user = (req as AuthenticatedRequest).user;
    if (!user) return helpers.fail(res, 'Sign in to revoke a paired device.', 400);
    const token = listApiTokensForUser(user.id).find((entry) => entry.id === req.params.id);
    if (!token) return helpers.fail(res, 'That device is not paired to this account.', 404);
    revokeApiToken(token.id);
    helpers.addActivity({
      type: 'mobile.device.revoked',
      title: 'Device unpaired from mobile access',
      message: `${user.name} revoked "${token.name}" for mobile access.`,
      tone: 'amber',
      status: 'info',
      entityType: 'users',
      entityId: user.id,
    });
    return helpers.respond(res, { id: token.id, revoked: true });
  });

  return router;
}
