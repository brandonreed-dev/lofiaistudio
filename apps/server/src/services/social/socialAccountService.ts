import { randomUUID } from 'crypto';
import type { SocialAccount, SocialAccountStatus, SocialAccountTestResult, SocialSummary } from '@lofiaistudio/shared';
import {
  isSocialPlatform,
  isSocialPlatformImplemented,
  socialPlatformBlocker,
  socialPlatformDef,
} from '@lofiaistudio/shared';
import type { Patch } from '@lofiaistudio/shared';
import { decrypt, encrypt } from '../cloudKeys.js';
import { socialAccountRepository, socialInboundRepository, socialPostRepository } from '../repositories/index.js';
import { asSocialApiError, SocialApiError, socialPlatformHint } from './errors.js';
import { blueskyCreateSession, blueskyGetProfile, type BlueskyDeps } from './blueskyClient.js';
import { redditCreateSession, redditIdentity } from './redditClient.js';
import { xIdentity, type XAppCredentials } from './xClient.js';

/**
 * Social accounts: storage, secrets, verification and the derived summary.
 *
 * **Three rules, and each one is a real failure it prevents:**
 *
 * 1. **A secret never leaves the server.** Every read goes through
 *    `toAccountSummary`, which replaces `accessToken`/`refreshToken`/`appSecret` with
 *    a mask. This is the channels rule, and the reason a route must never answer
 *    with a repository row directly.
 * 2. **A blank secret means "unchanged".** `PUT` merges, so a form that re-sent its
 *    masked value would overwrite the ciphertext with bullets — and a form that sent
 *    `undefined` would erase it. A mask echoed back is recognised and ignored.
 * 3. **Nothing is stored until the platform has accepted it.** `testCredentials()`
 *    signs in and returns the identity, and `createAccount()` calls it first, so a
 *    typo cannot leave a half-configured account behind (the Channels dialog's rule).
 */

/** A connection attempt, as the dialog submits it. */
export interface SocialAccountInput {
  platform?: unknown;
  name?: string;
  handle?: string;
  enabled?: boolean;
  instanceUrl?: string;
  /** Stored secrets: a real value replaces, a mask or an empty string leaves alone. */
  accessToken?: string;
  refreshToken?: string;
  tokenSecret?: string;
  /**
   * The platform's long-lived secret, under the name the catalogue declares for it.
   *
   * One field serves three meanings — Bluesky's **app password**, Reddit's client secret and X's
   * consumer secret — because every one of them is "the credential that renews the session". The
   * name is the contract: `socialCredentialFields(platform)` posts this key, so a platform whose
   * spec spelled it differently would send a credential this interface never reads.
   */
  appSecret?: string;
  /** Transient credentials, used to obtain a session and never stored. */
  clientId?: string;
  clientSecret?: string;
  username?: string;
  password?: string;
  /** Where the account publishes, when the platform needs a destination (Reddit's subreddit). */
  target?: string;
  /**
   * The project the account belongs to, **read only on create**.
   *
   * An account is created by someone working inside a project, so the panel stamps it. `updateAccount`
   * deliberately never reads this: an edit (a renamed handle, a replaced token) must not move the
   * account between projects, which is the sprint's "updates never write `projectId`" rule.
   */
  projectId?: string;
}

/** Replace a secret with a recognisable stub. The head is kept so a user can tell two apart. */
export function maskSecret(value: string): string {
  // Masking a mask is a no-op, so echoing one back cannot double up on the bullets.
  if (!value || value.includes('•••')) return value;
  return `${value.slice(0, 5)}•••`;
}

/** True when a value came back to us as a mask rather than a real secret. */
export function isMaskedSecret(value: string): boolean {
  return value.includes('•••');
}

/**
 * A blank or masked secret means "leave the stored one alone".
 *
 * Returns `undefined` for "keep", and the trimmed plaintext otherwise.
 */
function replacementSecret(candidate: string | undefined): string | undefined {
  const value = candidate?.trim() ?? '';
  if (!value || isMaskedSecret(value)) return undefined;
  return value;
}

/** A stored account with its secrets replaced by masks — the only shape a route may return. */
export function toAccountSummary(account: SocialAccount): SocialAccount {
  return {
    ...account,
    ...(account.accessToken ? { accessToken: maskSecret(decrypt(account.accessToken)) } : {}),
    ...(account.refreshToken ? { refreshToken: maskSecret(decrypt(account.refreshToken)) } : {}),
    ...(account.tokenSecret ? { tokenSecret: maskSecret(decrypt(account.tokenSecret)) } : {}),
    ...(account.appSecret ? { appSecret: maskSecret(decrypt(account.appSecret)) } : {}),
  };
}

/** Every account, masked, in creation order. */
export function listAccounts(): SocialAccount[] {
  return socialAccountRepository.list().map(toAccountSummary);
}

/** One account by id, masked. */
export function getAccount(id: string): SocialAccount | undefined {
  const account = socialAccountRepository.list().find((candidate) => candidate.id === id);
  return account ? toAccountSummary(account) : undefined;
}

/**
 * The plaintext credentials for an account, for a service that has to call the
 * platform. Deliberately **not** exposed through a route: it is the one function that
 * returns a real secret, and its only callers are the sync and publish paths.
 */
export function revealCredentials(account: SocialAccount): {
  accessToken: string;
  refreshToken: string;
  tokenSecret: string;
  appSecret: string;
} {
  return {
    accessToken: account.accessToken ? decrypt(account.accessToken) : '',
    refreshToken: account.refreshToken ? decrypt(account.refreshToken) : '',
    tokenSecret: account.tokenSecret ? decrypt(account.tokenSecret) : '',
    appSecret: account.appSecret ? decrypt(account.appSecret) : '',
  };
}

/** The optional PDS override, only when the account named one. */
function instance(input: SocialAccountInput): { pdsUrl?: string } {
  const url = input.instanceUrl?.trim();
  return url ? { pdsUrl: url } : {};
}

/**
 * What a successful sign-in produces: the report the dialog shows, plus the secrets the account
 * must keep.
 *
 * Verification and storage read the **same** sign-in. Calling `testCredentials` from
 * `createAccount` and then signing in again would be two calls that can disagree — and for
 * Reddit the second one would need the password, which by then we have deliberately dropped.
 */
interface VerifiedAccount {
  test: SocialAccountTestResult;
  /** The platform's own account id (`did:plc:…`, a Reddit username). */
  externalId?: string;
  /** Plaintext clone of the credentials to store; the caller encrypts them. */
  secrets: { accessToken?: string; refreshToken?: string; tokenSecret?: string; appSecret?: string };
  /** Reddit's app id — an identifier, not a secret, so it is stored in the clear. */
  clientId?: string;
}

/**
 * Sign in with the credentials in `input` and report the identity, without storing anything.
 *
 * A refusal is *returned*, not thrown: it is a report about a draft, and the dialog shows it
 * beside the field.
 */
export async function verifyCredentials(input: SocialAccountInput, deps: BlueskyDeps = {}): Promise<VerifiedAccount> {
  const empty = (error: string): VerifiedAccount => ({ test: { success: false, error }, secrets: {} });

  if (!isSocialPlatform(input.platform)) return empty('Choose a platform first.');
  const platform = input.platform;
  if (!isSocialPlatformImplemented(platform)) {
    // The refusal names the reason rather than a generic "unsupported".
    return empty(socialPlatformBlocker(platform) ?? 'This platform is not implemented in this build.');
  }

  try {
    if (platform === 'bluesky') {
      const handle = (input.handle ?? '').trim().replace(/^@/, '');
      // One name for one credential: `appSecret` is the field the catalogue declares, the dialog
      // posts and the account stores. Accepting an alias beside it is what let the two vocabularies
      // drift apart — the dialog spoke `appPassword` and this service heard nothing.
      const appPassword = replacementSecret(input.appSecret);
      if (!handle) return empty('Enter the account handle.');
      if (!appPassword) return empty('Enter the app password.');

      const session = await blueskyCreateSession(deps, { handle, appPassword, ...instance(input) });
      // A session proves the credentials; the profile supplies the audience figure, so it is
      // fetched here rather than waiting for the first sync to fill it in.
      const profile = await blueskyGetProfile(deps, { actor: session.did, ...instance(input) });
      return {
        test: {
          success: true,
          identity: `@${profile.handle || session.handle}`,
          ...(typeof profile.followersCount === 'number' ? { followersCount: profile.followersCount } : {}),
        },
        externalId: session.did,
        secrets: { appSecret: appPassword },
      };
    }

    if (platform === 'reddit') {
      const clientId = (input.clientId ?? '').trim();
      const clientSecret = replacementSecret(input.clientSecret) ?? replacementSecret(input.appSecret) ?? '';
      const username = (input.username ?? '').trim();
      const password = replacementSecret(input.password) ?? '';
      if (!clientId) return empty('Enter the client id.');
      if (!clientSecret) return empty('Enter the client secret.');
      if (!username) return empty('Enter the Reddit username.');
      if (!password) return empty('Enter the Reddit password.');

      const session = await redditCreateSession(deps, { clientId, clientSecret, username, password });
      const identity = await redditIdentity(deps, session.accessToken);
      return {
        test: { success: true, identity: `u/${identity.name}` },
        externalId: identity.name,
        // The token lasts an hour and is refreshed from the refresh token against the same client
        // credentials, so all three have to be kept.
        secrets: {
          accessToken: session.accessToken,
          ...(session.refreshToken ? { refreshToken: session.refreshToken } : {}),
          appSecret: clientSecret,
        },
        clientId,
      };
    }

    if (platform === 'x') {
      // The token pair comes from the two-step PIN flow (see `xClient.ts`), so this branch only has to
      // prove it: one identity call decides whether the stored pair still works.
      const consumerKey = (input.clientId ?? '').trim();
      const consumerSecret = replacementSecret(input.clientSecret) ?? replacementSecret(input.appSecret) ?? '';
      const token = (input.accessToken ?? '').trim();
      const tokenSecret = (input.tokenSecret ?? '').trim();
      if (!consumerKey) return empty('Enter the consumer key.');
      if (!consumerSecret) return empty('Enter the consumer secret.');
      if (!token || !tokenSecret) return empty('Authorize on X first — the dialog needs the PIN step.');
      if (isMaskedSecret(token) || isMaskedSecret(tokenSecret)) return empty('Authorize on X again.');

      const app: XAppCredentials = { consumerKey, consumerSecret };
      const identity = await xIdentity(deps, { app, token: { token, tokenSecret } });
      return {
        test: {
          success: true,
          identity: `@${identity.handle}`,
          ...(typeof identity.followersCount === 'number' ? { followersCount: identity.followersCount } : {}),
        },
        externalId: identity.id,
        // Both halves of the token pair, plus the app credentials that sign every request: OAuth 1.0a
        // needs all four on every call, so all four are kept.
        secrets: { accessToken: token, tokenSecret, appSecret: consumerSecret },
        clientId: consumerKey,
      };
    }

    return empty(`No client for ${socialPlatformDef(platform)?.label ?? platform} yet.`);
  } catch (error) {
    const failure = asSocialApiError(error);
    return { test: { success: false, error: failure.message, hint: socialPlatformHint(failure.code) }, secrets: {} };
  }
}

/** The report alone — what `POST /accounts/test` answers. */
export async function testCredentials(
  input: SocialAccountInput,
  deps: BlueskyDeps = {},
): Promise<SocialAccountTestResult> {
  return (await verifyCredentials(input, deps)).test;
}

/**
 * Create an account, verifying it first.
 *
 * Throws `SocialApiError` when the platform refuses the credentials, so the route
 * answers 400 with the platform's own words rather than storing a dead row.
 */
export async function createAccount(input: SocialAccountInput, deps: BlueskyDeps = {}): Promise<SocialAccount> {
  if (!isSocialPlatform(input.platform)) {
    throw new SocialApiError('Choose a platform first.', 'refused');
  }
  const platform = input.platform;
  if (!isSocialPlatformImplemented(platform)) {
    throw new SocialApiError(
      socialPlatformBlocker(platform) ?? 'This platform is not implemented in this build.',
      'refused',
    );
  }

  const verified = await verifyCredentials(input, deps);
  if (!verified.test.success) {
    throw new SocialApiError(verified.test.error ?? 'The platform refused the credentials.', 'invalid-credentials');
  }

  const now = new Date().toISOString();
  const handle = (input.handle ?? '').trim().replace(/^@/, '');
  const target = input.target?.trim() ?? '';

  const account: SocialAccount = {
    id: randomUUID(),
    platform,
    name: input.name?.trim() || verified.test.identity || handle,
    handle: verified.test.identity ?? handle,
    enabled: input.enabled ?? true,
    status: 'connected',
    ...(input.instanceUrl?.trim() ? { instanceUrl: input.instanceUrl.trim() } : {}),
    ...(verified.externalId ? { externalId: verified.externalId } : {}),
    ...(verified.clientId ? { clientId: verified.clientId } : {}),
    ...(target ? { target } : {}),
    // Stamped once, at creation. The account's project is not an editable field anywhere.
    ...(input.projectId?.trim() ? { projectId: input.projectId.trim() } : {}),
    ...secretsToStore(verified.secrets),
    ...(typeof verified.test.followersCount === 'number'
      ? { followersCount: verified.test.followersCount, followersReportedAt: now }
      : {}),
    lastSyncAt: now,
    createdAt: now,
    updatedAt: now,
  };

  socialAccountRepository.add(account);
  return toAccountSummary(account);
}

/**
 * Encrypt the plaintext secrets a verification produced, omitting the ones it did not.
 *
 * Bluesky returns only the app password (its session JWTs are re-derived on every call);
 * Reddit returns a short-lived token, the refresh token that renews it, and the client secret
 * that refresh is authenticated with. Storing "whatever came back" is what keeps the two
 * platforms from each needing their own branch here.
 */
function secretsToStore(secrets: VerifiedAccount['secrets']): Partial<SocialAccount> {
  return {
    ...(secrets.accessToken ? { accessToken: encrypt(secrets.accessToken) } : {}),
    ...(secrets.refreshToken ? { refreshToken: encrypt(secrets.refreshToken) } : {}),
    ...(secrets.tokenSecret ? { tokenSecret: encrypt(secrets.tokenSecret) } : {}),
    ...(secrets.appSecret ? { appSecret: encrypt(secrets.appSecret) } : {}),
  };
}

/**
 * Patch an account.
 *
 * A masked or blank secret leaves the stored ciphertext untouched — the one rule that
 * makes a form which always submits every field safe.
 */
export function updateAccount(id: string, patch: SocialAccountInput): SocialAccount | undefined {
  const existing = socialAccountRepository.list().find((candidate) => candidate.id === id);
  if (!existing) return undefined;

  // `Patch`, not `Partial`: clearing an instance URL needs an explicit `undefined`, which
  // `Partial` cannot express under `exactOptionalPropertyTypes` (`docs/refactor/06-conventions.md` §4).
  //
  // `projectId` is absent from this list on purpose: an account's project is set once, at creation, and
  // an edit — a renamed handle, a replaced token — must never move it between projects.
  const updates: Patch<SocialAccount> = { updatedAt: new Date().toISOString() };
  if (typeof patch.name === 'string' && patch.name.trim()) updates.name = patch.name.trim();
  if (typeof patch.handle === 'string' && patch.handle.trim()) updates.handle = patch.handle.trim();
  if (typeof patch.enabled === 'boolean') updates.enabled = patch.enabled;
  if (patch.instanceUrl !== undefined) updates.instanceUrl = String(patch.instanceUrl).trim() || undefined;
  if (patch.target !== undefined) updates.target = String(patch.target).trim() || undefined;

  const accessToken = replacementSecret(patch.accessToken);
  if (accessToken) updates.accessToken = encrypt(accessToken);
  const refreshToken = replacementSecret(patch.refreshToken);
  if (refreshToken) updates.refreshToken = encrypt(refreshToken);
  const appSecret = replacementSecret(patch.appSecret);
  if (appSecret) updates.appSecret = encrypt(appSecret);

  const updated = socialAccountRepository.update(id, updates);
  return updated ? toAccountSummary(updated) : undefined;
}

/** Remove an account. Returns whether a row was there. */
export function removeAccount(id: string): boolean {
  return socialAccountRepository.remove(id);
}

/** Record the outcome of a call that did not throw, so the card says what happened. */
export function markAccountStatus(id: string, status: SocialAccountStatus, error?: string): void {
  socialAccountRepository.update(id, {
    status,
    updatedAt: new Date().toISOString(),
    ...(error ? { lastError: error } : {}),
  });
}

/**
 * The one summary read the sidebar badge and the panel's KPI row share.
 *
 * Every figure here is either a count of rows (a real zero) or a sum over the accounts
 * that reported the value, with `followersReportedBy` as its coverage — so the panel can
 * print "reported by 1 of 3 accounts" instead of a total that looks complete.
 */
export function socialSummary(): SocialSummary {
  const accounts = socialAccountRepository.list();
  const inbound = socialInboundRepository.list();
  const posts = socialPostRepository.list();

  const withFollowers = accounts.filter((account) => typeof account.followersCount === 'number');
  const scheduled = posts.filter((post) => post.status === 'scheduled');
  const nextScheduledAt = scheduled
    .map((post) => post.scheduledAt)
    .filter((value): value is string => typeof value === 'string')
    .sort()[0];

  return {
    totalAccounts: accounts.length,
    connectedAccounts: accounts.filter((account) => account.status === 'connected').length,
    enabledAccounts: accounts.filter((account) => account.enabled).length,
    unreadInbound: inbound.filter((item) => !item.read).length,
    awaitingReply: inbound.filter((item) => !item.repliedAt).length,
    followers: withFollowers.reduce((total, account) => total + (account.followersCount ?? 0), 0),
    followersReportedBy: withFollowers.length,
    scheduledPosts: scheduled.length,
    ...(nextScheduledAt ? { nextScheduledAt } : {}),
  };
}
