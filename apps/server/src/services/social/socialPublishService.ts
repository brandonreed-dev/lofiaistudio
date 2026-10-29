import type { SocialAccount, SocialPost, SocialPublishOutcome } from '@lofiaistudio/shared';
import { socialPlatformBlocker, socialPlatformDef } from '@lofiaistudio/shared';
import { socialAccountRepository, socialPostRepository } from '../repositories/index.js';
import { createLogger } from '../logger.js';
import { asSocialApiError, SocialApiError } from './errors.js';
import { blueskyCreateSession, blueskyPublishPost, blueskyPostUrl, type SocialFetch } from './blueskyClient.js';
import { redditRefreshSession, redditSubmit } from './redditClient.js';
import { markAccountStatus, revealCredentials } from './socialAccountService.js';

const log = createLogger('social');

/**
 * Publishing: one post, one row per target.
 *
 * **A fan-out is not all-or-nothing.** A post can reach Bluesky and be refused by Reddit, and the
 * honest record of that is a per-target outcome plus a `partial` status — not a single "failed"
 * that hides the network it did reach, and not a "published" that claims the one it did not.
 *
 * **A post is claimed before it is sent.** `publishing` is written first, so a second trigger (the
 * queue tick and a user pressing *Publish now*, or two ticks) cannot double-post. The claim is also
 * why a failure is recorded and **not retried automatically**: a retry is a decision, and silently
 * re-sending to a network that may have accepted the first attempt is worse than leaving the row
 * visibly failed.
 */

export interface SocialPublishDeps {
  /** Injected in tests; production goes through the SSRF guard inside each client. */
  fetchImpl?: SocialFetch;
}

/** A refusal the caller can act on, with the status the route should answer. */
export class SocialPostRefused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SocialPostRefused';
  }
}

/** Posts whose `scheduledAt` has arrived, in the order they were due. */
export function duePosts(posts: SocialPost[], now: Date = new Date()): SocialPost[] {
  const at = now.getTime();
  return posts
    .filter((post) => post.status === 'scheduled' && typeof post.scheduledAt === 'string')
    .filter((post) => {
      const due = Date.parse(post.scheduledAt!);
      // A timestamp this parser rejects fails **closed**: `NaN <= at` is false, so a malformed row
      // does not publish on every tick. The Jobs scheduler makes the same call.
      return Number.isFinite(due) && due <= at;
    })
    .sort((left, right) => Date.parse(left.scheduledAt!) - Date.parse(right.scheduledAt!));
}

/**
 * Claim a post for publishing.
 *
 * Throws a `SocialPostRefused` the route maps to a status: an already-published post is a **409**
 * (not a 400 — the request is valid, the state is wrong), and so is one already in flight.
 */
function claim(post: SocialPost): SocialPost {
  if (post.status === 'published') {
    throw new SocialPostRefused('This post has already been published.', 409);
  }
  if (post.status === 'publishing') {
    throw new SocialPostRefused('This post is already being published.', 409);
  }
  if (post.targetAccountIds.length === 0) {
    throw new SocialPostRefused('Choose at least one account to publish to.', 400);
  }

  const claimed = socialPostRepository.update(post.id, {
    status: 'publishing',
    updatedAt: new Date().toISOString(),
  });
  if (!claimed) throw new SocialPostRefused('This post no longer exists.', 404);
  return claimed;
}

/**
 * Publish one post now, to every account it targets.
 *
 * Returns the stored row whatever the outcome — a post that failed on every network is still a
 * post, with the reasons on it.
 */
export async function publishPost(post: SocialPost, deps: SocialPublishDeps = {}): Promise<SocialPost> {
  const claimed = claim(post);
  const accounts = socialAccountRepository.list();
  const outcomes: SocialPublishOutcome[] = [];

  for (const accountId of claimed.targetAccountIds) {
    const account = accounts.find((candidate) => candidate.id === accountId);
    outcomes.push(await publishToAccount(claimed, accountId, account, deps));
  }

  const succeeded = outcomes.filter((outcome) => outcome.status === 'published').length;
  const status: SocialPost['status'] =
    succeeded === outcomes.length ? 'published' : succeeded === 0 ? 'failed' : 'partial';
  const now = new Date().toISOString();

  const updated = socialPostRepository.update(claimed.id, {
    status,
    results: outcomes,
    ...(succeeded > 0 ? { publishedAt: now } : {}),
    updatedAt: now,
  });

  log.info(`Post ${claimed.id} → ${status} (${succeeded}/${outcomes.length})`);
  return updated ?? claimed;
}

/** Publish to one account, mapping every failure onto a recorded outcome. */
async function publishToAccount(
  post: SocialPost,
  accountId: string,
  account: SocialAccount | undefined,
  deps: SocialPublishDeps,
): Promise<SocialPublishOutcome> {
  const at = new Date().toISOString();
  const failed = (error: string): SocialPublishOutcome => ({ accountId, status: 'failed', at, error });

  if (!account) return failed('The account this post targets no longer exists.');
  if (!account.enabled) return failed('The account is paused. Enable it to publish.');

  const blocker = socialPlatformBlocker(account.platform);
  if (blocker) return failed(blocker);

  try {
    const created = await send(post, account, deps);
    return { accountId, status: 'published', externalUrl: created.url, externalId: created.id, at };
  } catch (error) {
    const failure = asSocialApiError(error);
    // An expired credential is a state the *card* should show, not only this row's error.
    if (failure.code === 'unauthorized' || failure.code === 'invalid-credentials') {
      markAccountStatus(account.id, 'needs_reauth', failure.message);
    }
    return failed(failure.message);
  }
}

/** The platform dispatch: each branch resolves its own credential, and keeps both identifiers. */
async function send(
  post: SocialPost,
  account: SocialAccount,
  deps: SocialPublishDeps,
): Promise<{ url: string; id: string }> {
  const secrets = revealCredentials(account);

  if (account.platform === 'bluesky') {
    // The app password is the long-lived credential, so a session is minted per publish rather
    // than stored: a JWT kept overnight would be a second secret that can expire unnoticed.
    const session = await blueskyCreateSession(deps, {
      handle: account.handle,
      appPassword: secrets.appSecret,
      ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
    });
    const record = await blueskyPublishPost(deps, {
      did: session.did,
      accessJwt: session.accessJwt,
      text: post.body,
      ...(account.instanceUrl ? { pdsUrl: account.instanceUrl } : {}),
    });
    // Both identifiers are kept: the URL for a human, the AT-URI for the engagement re-read.
    return { url: blueskyPostUrl(session.handle, record.uri), id: record.uri };
  }

  if (account.platform === 'reddit') {
    // Refreshed on every publish rather than on a timer: Reddit's token lasts an hour, and one
    // extra request is cheaper than a clock nobody can verify.
    const session = await redditRefreshSession(deps, {
      clientId: account.clientId ?? '',
      clientSecret: secrets.appSecret,
      refreshToken: secrets.refreshToken,
    });
    const submission = await redditSubmit(deps, {
      accessToken: session.accessToken,
      subreddit: account.target ?? '',
      // A Reddit submission is a title plus a body, where every other platform has one field:
      // the post's title is the title, and its body is the text.
      title: post.name,
      text: post.body,
    });
    return { url: submission.url, id: submission.id };
  }

  throw new SocialApiError(
    `${socialPlatformDef(account.platform)?.label ?? account.platform} has no publisher in this build.`,
    'refused',
  );
}
