import { randomUUID } from 'crypto';
import type { SocialAccount, SocialInboundItem, SocialMetricsSnapshot, SocialSyncResult } from '@lofiaistudio/shared';
import {
  socialAccountRepository,
  socialInboundRepository,
  socialMetricsRepository,
  socialPostRepository,
} from '../repositories/index.js';
import { createLogger } from '../logger.js';
import { asSocialApiError, SocialApiError } from './errors.js';
import {
  blueskyCreateSession,
  blueskyGetEngagement,
  blueskyGetProfile,
  blueskyListInbound,
  type SocialFetch,
} from './blueskyClient.js';
import { redditInbox, redditRefreshSession } from './redditClient.js';
import { xIdentity } from './xClient.js';
import { markAccountStatus, revealCredentials } from './socialAccountService.js';

const log = createLogger('social');

/**
 * The inbound pass: audience counts, comments and DMs, and engagement on what we published.
 *
 * **Deduped on `(accountId, platformMessageId)`.** A platform re-delivers what it did not see
 * acknowledged, and a sync that ran twice must not double the feed — the same rule the IMAP and
 * channel relays use, for the same reason.
 *
 * **Nothing is invented.** Bluesky reports a follower count, so a snapshot is recorded and the growth
 * chart has real points; Reddit reports karma, so no snapshot is recorded and the audience figure keeps
 * saying `—`. A sync that fails records the reason on the account rather than pretending a pass
 * happened.
 */

export interface SocialSyncDeps {
  /** Injected in tests; production goes through the SSRF guard inside each client. */
  fetchImpl?: SocialFetch;
}

/** How often the periodic pass re-reads an account. */
export const SOCIAL_SYNC_INTERVAL_MS = 15 * 60_000;

/** The accounts a periodic pass should visit: enabled, and not synced within the interval. */
export function dueAccounts(accounts: SocialAccount[], now: Date = new Date()): SocialAccount[] {
  const at = now.getTime();
  return accounts.filter((account) => {
    if (!account.enabled) return false;
    // A paused account is not synced: the user turned it off, and polling it anyway would contradict
    // the switch they can see.
    if (!account.lastSyncAt) return true;
    const last = Date.parse(account.lastSyncAt);
    // An unparseable timestamp means "never synced", not "never sync again".
    if (!Number.isFinite(last)) return true;
    return at - last >= SOCIAL_SYNC_INTERVAL_MS;
  });
}

/** Items that are not already stored, matched on the platform's own message id. */
export function freshInbound(existing: SocialInboundItem[], incoming: SocialInboundItem[]): SocialInboundItem[] {
  const seen = new Set(existing.map((item) => `${item.accountId}:${item.platformMessageId}`));
  return incoming.filter((item) => !seen.has(`${item.accountId}:${item.platformMessageId}`));
}

/**
 * Sync one account.
 *
 * Returns a result rather than throwing: a failed pass is a state the row shows (`needs_reauth`,
 * `lastError`), and one account being down must not stop the others.
 */
export async function syncAccount(account: SocialAccount, deps: SocialSyncDeps = {}): Promise<SocialSyncResult> {
  const result: SocialSyncResult = { accountId: account.id, ok: false, newInbound: 0 };

  if (!account.enabled) {
    return { ...result, error: 'The account is paused.' };
  }

  try {
    const secrets = revealCredentials(account);
    const existing = socialInboundRepository.list();
    const incoming = await fetchInbound(account, secrets, deps);
    const fresh = freshInbound(existing, incoming);

    for (const item of fresh) socialInboundRepository.add(item);

    const followers = await captureAudience(account, secrets, deps);

    socialAccountRepository.update(account.id, {
      status: 'connected',
      lastSyncAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...(typeof followers === 'number'
        ? { followersCount: followers, followersReportedAt: new Date().toISOString() }
        : {}),
    });

    await refreshEngagement(account, deps);

    log.info(`Synced ${account.platform}/${account.name}: ${fresh.length} new`);
    return {
      ...result,
      ok: true,
      newInbound: fresh.length,
      ...(typeof followers === 'number' ? { followersCount: followers } : {}),
    };
  } catch (error) {
    const failure = asSocialApiError(error);
    // A refused credential is a state the card must show; anything else is a failed attempt with its
    // reason, and the next pass retries.
    const status = failure.code === 'unauthorized' || failure.code === 'invalid-credentials' ? 'needs_reauth' : 'error';
    markAccountStatus(account.id, status, failure.message);
    log.warn({ err: error }, `Sync failed for ${account.platform}/${account.name}`);
    return { ...result, error: failure.message };
  }
}

/** Every enabled account, each isolated from the others' failures. */
export async function syncAll(deps: SocialSyncDeps = {}): Promise<SocialSyncResult[]> {
  const results: SocialSyncResult[] = [];
  for (const account of socialAccountRepository.list()) {
    if (!account.enabled) continue;
    results.push(await syncAccount(account, deps));
  }
  return results;
}

/** The platform dispatch for the inbound side. */
async function fetchInbound(
  account: SocialAccount,
  secrets: { accessToken: string; refreshToken: string; appSecret: string },
  deps: SocialSyncDeps,
): Promise<SocialInboundItem[]> {
  const received = new Date().toISOString();

  if (account.platform === 'bluesky') {
    const session = await blueskyCreateSession(deps, {
      handle: account.handle,
      appPassword: secrets.appSecret,
      ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
    });
    const notifications = await blueskyListInbound(deps, {
      accessJwt: session.accessJwt,
      ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
    });
    return notifications.map((entry) => ({
      id: randomUUID(),
      accountId: account.id,
      platformMessageId: entry.id,
      // A Bluesky reply and a mention both arrive as a post; neither is a DM, which the API does not
      // expose to an app password at all.
      kind: entry.reason === 'mention' ? 'mention' : 'reply',
      author: entry.author,
      authorHandle: entry.authorHandle,
      body: entry.text,
      receivedAt: entry.indexedAt || received,
      read: false,
      ...(entry.url ? { externalUrl: entry.url } : {}),
      // Carried only when the platform reported the whole thread — the publisher falls back to a
      // mention otherwise, which the composer's own note already says.
      ...(entry.replyTo ? { replyTo: entry.replyTo } : {}),
    }));
  }

  if (account.platform === 'reddit') {
    const session = await redditRefreshSession(deps, {
      clientId: account.clientId ?? '',
      clientSecret: secrets.appSecret,
      refreshToken: secrets.refreshToken,
    });
    const inbox = await redditInbox(deps, { accessToken: session.accessToken });
    return inbox.map((entry) => ({
      id: randomUUID(),
      accountId: account.id,
      platformMessageId: entry.id,
      kind: entry.kind,
      author: entry.author,
      body: entry.body,
      receivedAt: entry.receivedAt || received,
      read: false,
      ...(entry.url ? { externalUrl: entry.url } : {}),
    }));
  }

  if (account.platform === 'x') {
    // X has **no inbound reader here**, and that is a real limitation rather than a bug: the mentions
    // timeline needs a paid tier this build cannot bill. Returning nothing keeps the pass useful — the
    // audience snapshot below still runs — instead of failing the account on every tick.
    return [];
  }

  throw new SocialApiError(`${account.platform} has no inbound reader in this build.`, 'refused');
}

/**
 * Record the audience count, when the platform reports one.
 *
 * Bluesky does; Reddit reports karma, so it records nothing and the panel keeps printing `—`. A
 * snapshot is written per pass, which is what gives the growth chart real points rather than a line
 * interpolated between two guesses.
 */
async function captureAudience(
  account: SocialAccount,
  secrets: { accessToken: string; refreshToken: string; tokenSecret: string; appSecret: string },
  deps: SocialSyncDeps,
): Promise<number | undefined> {
  const followers =
    account.platform === 'bluesky'
      ? await blueskyFollowers(account, secrets, deps)
      : account.platform === 'x'
        ? await xFollowers(account, secrets, deps)
        : // Reddit reports karma, not followers, so it records nothing and the panel keeps printing `—`.
          undefined;

  if (typeof followers !== 'number') return undefined;

  const snapshot: SocialMetricsSnapshot = {
    id: randomUUID(),
    accountId: account.id,
    capturedAt: new Date().toISOString(),
    followers,
  };
  socialMetricsRepository.add(snapshot);
  return followers;
}

/** Bluesky's own follower count, from the profile the session resolves. */
async function blueskyFollowers(
  account: SocialAccount,
  secrets: { appSecret: string },
  deps: SocialSyncDeps,
): Promise<number | undefined> {
  const session = await blueskyCreateSession(deps, {
    handle: account.handle,
    appPassword: secrets.appSecret,
    ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
  });
  const profile = await blueskyGetProfile(deps, {
    actor: session.did,
    ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
  });
  return typeof profile.followersCount === 'number' ? profile.followersCount : undefined;
}

/** X's follower count, from `public_metrics` on the account it already knows. */
async function xFollowers(
  account: SocialAccount,
  secrets: { accessToken: string; tokenSecret: string; appSecret: string },
  deps: SocialSyncDeps,
): Promise<number | undefined> {
  const identity = await xIdentity(deps, {
    app: { consumerKey: account.clientId ?? '', consumerSecret: secrets.appSecret },
    token: { token: secrets.accessToken, tokenSecret: secrets.tokenSecret },
  });
  return typeof identity.followersCount === 'number' ? identity.followersCount : undefined;
}

/**
 * Re-read engagement for what we published recently.
 *
 * **Bluesky only, and only where we kept the platform id.** `getPosts` answers likes, replies and
 * reposts for up to 25 post ids in one call, so this is one request per account per pass rather than
 * one per post. Reddit's score is not comparable to those three counts, so it is left absent rather
 * than mapped into a field that means something else.
 */
async function refreshEngagement(account: SocialAccount, deps: SocialSyncDeps): Promise<void> {
  if (account.platform !== 'bluesky') return;

  const published = socialPostRepository
    .list()
    .filter((post) => post.results.some((result) => result.accountId === account.id && result.externalId));
  if (published.length === 0) return;

  // No session here: `app.bsky.feed.getPosts` is a public endpoint, so this read needs no credential —
  // which is also why it cannot fail with a refusal and must not look like it could.
  // The most recent 25, because the endpoint caps a batch at 25 and the newest posts are the ones
  // whose engagement still moves.
  const uris = published
    .flatMap((post) =>
      post.results
        .filter((result) => result.accountId === account.id && result.externalId)
        .map((result) => ({ postId: post.id, uri: result.externalId! })),
    )
    .slice(-25);

  const engagement = await blueskyGetEngagement(deps, {
    uris: uris.map((entry) => entry.uri),
    ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
  });
  if (engagement.size === 0) return;

  for (const post of published) {
    const results = post.results.map((result) => {
      if (result.accountId !== account.id || !result.externalId) return result;
      const counts = engagement.get(result.externalId);
      return counts ? { ...result, engagement: counts } : result;
    });
    socialPostRepository.update(post.id, { results, updatedAt: new Date().toISOString() });
  }
}
