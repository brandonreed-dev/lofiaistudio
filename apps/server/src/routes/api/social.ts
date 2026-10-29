import { Router } from 'express';
import { randomUUID } from 'crypto';
import type { SocialPost } from '@lofiaistudio/shared';
import {
  IMPLEMENTED_SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_DEFS,
  crudCreateSchema,
  crudUpdateSchema,
  isSocialPlatform,
  socialPlatformBlocker,
} from '@lofiaistudio/shared';
import { createApiRouteHelpers } from './context.js';
import {
  socialAccountRepository,
  socialInboundRepository,
  socialMetricsRepository,
  socialPostRepository,
} from '../../services/repositories/index.js';
import { asSocialApiError } from '../../services/social/errors.js';
import { xAccessToken, xRequestToken, type XDeps } from '../../services/social/xClient.js';
import { decrypt, encrypt } from '../../services/cloudKeys.js';
import { buildSocialAnalytics, parseAnalyticsWindow } from '../../services/social/socialAnalyticsService.js';
import { publishPost, SocialPostRefused } from '../../services/social/socialPublishService.js';
import { syncAccount, syncAll } from '../../services/social/socialSyncService.js';
import {
  createAccount,
  getAccount,
  listAccounts,
  removeAccount,
  socialSummary,
  testCredentials,
  updateAccount,
  type SocialAccountInput,
} from '../../services/social/socialAccountService.js';

/**
 * The Socials API.
 *
 * **Mounted at `/social`**, so the public paths are `GET /social/platforms`,
 * `GET /social/summary`, `GET/POST /social/accounts`, `GET/PUT/DELETE
 * /social/accounts/:id` and `POST /social/accounts/test`.
 *
 * **Why the accounts surface is written out rather than handed to
 * `createCrudRoutes`.** Two reasons, both of which the generic surface cannot
 * express: a create has to **verify the credentials with the platform before
 * storing anything**, and a read must **mask every secret** (the service does, and
 * this router is the only thing allowed to serialise an account). The calendar
 * route is hand-written for the same class of reason — a write that has to do
 * something after storing.
 *
 * `POST /accounts/test` deliberately answers **200** with `{ success: false }` for
 * a credential the platform refused: it is a report about a draft, not a failed
 * request, and a 400 would make the client's toast machinery treat a normal
 * "wrong password" as a server fault.
 */
/**
 * The X endpoints take injected deps, so a route test can drive the two-step flow without a network —
 * the same seam the services use. Production passes nothing and `safeFetch` is used.
 */
export function createSocialRouter(xDeps: XDeps = {}): Router {
  const router = Router();
  const { respond, fail, addActivity, parseBody } = createApiRouteHelpers(router);

  /**
   * Refuse a post the composer could not have produced.
   *
   * A draft may target nothing — you can write copy before choosing where it goes — so only the
   * *publish* path insists on a target. `scheduledAt` must parse, because the queue's due-filter
   * reads it and a malformed value would silently never fire.
   */
  function validatePost(body: Record<string, unknown>, existing?: SocialPost): string | undefined {
    const targets = body.targetAccountIds ?? existing?.targetAccountIds;
    if (targets !== undefined) {
      if (!Array.isArray(targets) || targets.some((value) => typeof value !== 'string')) {
        return 'targetAccountIds must be a list of strings';
      }
    }

    const scheduledAt = body.scheduledAt ?? existing?.scheduledAt;
    if (typeof scheduledAt === 'string' && scheduledAt && !Number.isFinite(Date.parse(scheduledAt))) {
      return 'scheduledAt must be an ISO timestamp';
    }
    return undefined;
  }

  /** The account ids a body carries, ignoring anything that is not a string. */
  function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  }

  /** The platform catalogue, with what each one needs and why it is or is not available. */
  router.get('/platforms', (_req, res) => {
    respond(
      res,
      SOCIAL_PLATFORM_DEFS.map((def) => ({
        ...def,
        implemented: IMPLEMENTED_SOCIAL_PLATFORMS.includes(def.id),
        ...(socialPlatformBlocker(def.id) ? { blocker: socialPlatformBlocker(def.id) } : {}),
      })),
    );
  });

  /** The badge's and the KPI row's one read. */
  router.get('/summary', (_req, res) => {
    respond(res, socialSummary());
  });

  router.get('/accounts', (_req, res) => {
    respond(res, listAccounts());
  });

  router.get('/accounts/:id', (req, res) => {
    const account = getAccount(req.params.id!);
    if (!account) return fail(res, `socialAccounts entry not found: ${req.params.id}`, 404);
    respond(res, account);
  });

  /**
   * Verify a draft's credentials without storing them.
   *
   * The dialog's Save stays disabled until this passes — a typo cannot leave a
   * half-configured account behind.
   */
  router.post('/accounts/test', async (req, res) => {
    try {
      respond(res, await testCredentials((req.body ?? {}) as SocialAccountInput));
    } catch (error) {
      fail(res, asSocialApiError(error).message, 400);
    }
  });

  // ── The inbound feed ────────────────────────────────────────────────

  /**
   * Sync every enabled account, then answer the results.
   *
   * A per-account failure is *in* the answer rather than an HTTP error: one mailbox being down is not
   * a failed request, and the panel shows each row's outcome.
   */
  router.post('/sync', async (_req, res) => {
    try {
      const results = await syncAll();
      const changed = results.filter((result) => result.newInbound > 0).length;
      if (results.length > 0) {
        addActivity({
          type: 'socialAccounts.synced',
          title: 'Social feeds synced',
          message: `${changed} of ${results.length} account${results.length === 1 ? '' : 's'} had new items.`,
          tone: 'purple',
          status: 'info',
          entityType: 'socialAccounts',
        });
      }
      respond(res, results);
    } catch (error) {
      fail(res, error);
    }
  });

  router.post('/accounts/:id/sync', async (req, res) => {
    const account = socialAccountRepository.list().find((entry) => entry.id === req.params.id);
    if (!account) return fail(res, `socialAccounts entry not found: ${req.params.id}`, 404);

    const result = await syncAccount(account);
    respond(res, result, result.ok ? 200 : 502);
  });

  // ── X: the two-step PIN flow ────────────────────────────────────────

  /**
   * Step one: mint the authorisation URL.
   *
   * The request-token secret has to survive until the PIN comes back, and it must not sit in the
   * browser as plaintext — so it travels back **encrypted** as an opaque `pending` string and the
   * server keeps no state at all. A restart between the two steps therefore costs nothing, which is
   * the difference between this and an in-memory map.
   */
  router.post('/x/authorize', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const request = await xRequestToken(xDeps, {
        consumerKey: String(body.clientId ?? '').trim(),
        consumerSecret: String(body.clientSecret ?? '').trim(),
      });
      respond(res, {
        url: request.authorizeUrl,
        pending: encrypt(
          JSON.stringify({
            consumerKey: String(body.clientId ?? '').trim(),
            consumerSecret: String(body.clientSecret ?? '').trim(),
            requestToken: request.token,
            requestTokenSecret: request.tokenSecret,
          }),
        ),
      });
    } catch (error) {
      fail(res, asSocialApiError(error).message, 400);
    }
  });

  /** Step two: trade the PIN for a token pair, verify it, and store the account. */
  router.post('/x/complete', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      const pending = JSON.parse(decrypt(String(body.pending ?? ''))) as {
        consumerKey: string;
        consumerSecret: string;
        requestToken: string;
        requestTokenSecret: string;
      };
      const tokens = await xAccessToken(xDeps, {
        app: { consumerKey: pending.consumerKey, consumerSecret: pending.consumerSecret },
        request: { token: pending.requestToken, tokenSecret: pending.requestTokenSecret },
        pin: String(body.pin ?? ''),
      });

      const account = await createAccount(
        {
          platform: 'x',
          clientId: pending.consumerKey,
          clientSecret: pending.consumerSecret,
          accessToken: tokens.token,
          tokenSecret: tokens.tokenSecret,
          ...(typeof body.name === 'string' ? { name: body.name } : {}),
          // The same injected network the token exchange used: verification is one more X call.
        },
        xDeps,
      );
      addActivity({
        type: 'socialAccounts.created',
        title: 'Social account connected',
        message: `${account.name} was connected on X.`,
        tone: 'purple',
        status: 'success',
        entityType: 'socialAccounts',
        entityId: account.id,
      });
      respond(res, account, 201);
    } catch (error) {
      // A bad PIN and a bad app secret both arrive here as 401; the client shows the platform's words.
      fail(res, asSocialApiError(error).message, 400);
    }
  });

  // ── Analytics ───────────────────────────────────────────────────────

  /**
   * The Analytics tab's one read.
   *
   * A window the catalogue does not offer falls back to thirty days rather than erroring: `?window=7`
   * is a stale bookmark, not a client bug, and the payload says which window it actually answered for.
   */
  router.get('/analytics', (req, res) => {
    respond(
      res,
      buildSocialAnalytics(
        {
          accounts: socialAccountRepository.list(),
          posts: socialPostRepository.list(),
          inbound: socialInboundRepository.list(),
          snapshots: socialMetricsRepository.list(),
        },
        { windowDays: parseAnalyticsWindow(req.query.window) },
      ),
    );
  });

  /** The feed, newest first. Replied items stay: the record of an answer is worth keeping. */
  router.get('/inbox', (_req, res) => {
    respond(
      res,
      [...socialInboundRepository.list()].sort((left, right) =>
        (right.receivedAt ?? '').localeCompare(left.receivedAt ?? ''),
      ),
    );
  });

  /** Mark an item read (or unread). A write on a row that is otherwise the platform's. */
  router.put('/inbox/:id', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.read !== 'boolean') {
      // The same rule as the account switch: `"false"` reads as *on* to a human and as truthy to a check.
      return fail(res, 'read must be a boolean', 400);
    }
    const updated = socialInboundRepository.update(req.params.id!, { read: body.read });
    if (!updated) return fail(res, `socialInbox entry not found: ${req.params.id}`, 404);
    respond(res, updated);
  });

  router.post('/accounts', async (req, res) => {
    try {
      const account = await createAccount((req.body ?? {}) as SocialAccountInput);
      addActivity({
        type: 'socialAccounts.created',
        title: 'Social account connected',
        // The handle, never a secret: an activity row is read by humans and kept far longer
        // than a session.
        message: `${account.name} (${account.handle}) was connected on ${account.platform}.`,
        tone: 'green',
        status: 'success',
        entityType: 'socialAccounts',
        entityId: account.id,
      });
      respond(res, account, 201);
    } catch (error) {
      // A refused credential is a client mistake, so it reads as a 400 with the platform's
      // own words rather than as a server fault.
      fail(res, asSocialApiError(error).message, 400);
    }
  });

  router.put('/accounts/:id', (req, res) => {
    const patch = (req.body ?? {}) as SocialAccountInput;
    if (patch.platform !== undefined && !isSocialPlatform(patch.platform)) {
      return fail(res, `Unknown platform: ${String(patch.platform)}`, 400);
    }
    if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') {
      // `"false"` reads as *on* to a human and as truthy to a check — the rule the agent
      // capability validator sets.
      return fail(res, 'enabled must be a boolean', 400);
    }

    const account = updateAccount(req.params.id!, patch);
    if (!account) return fail(res, `socialAccounts entry not found: ${req.params.id}`, 404);

    addActivity({
      type: 'socialAccounts.updated',
      title: 'Social account updated',
      message: `${account.name} was updated.`,
      tone: 'purple',
      status: 'info',
      entityType: 'socialAccounts',
      entityId: account.id,
    });
    respond(res, account);
  });

  router.delete('/accounts/:id', (req, res) => {
    const existing = getAccount(req.params.id!);
    if (!removeAccount(req.params.id!)) {
      return fail(res, `socialAccounts entry not found: ${req.params.id}`, 404);
    }
    addActivity({
      type: 'socialAccounts.deleted',
      title: 'Social account removed',
      message: `${existing?.name ?? req.params.id} was removed.`,
      tone: 'amber',
      status: 'warning',
      entityType: 'socialAccounts',
      entityId: req.params.id,
    });
    respond(res, true);
  });

  // ── Posts & publishing ──────────────────────────────────────────────

  /** Every post, newest first. The queue and the composer both read this. */
  router.get('/posts', (_req, res) => {
    respond(
      res,
      [...socialPostRepository.list()].sort((left, right) =>
        (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
      ),
    );
  });

  router.post('/posts', (req, res) => {
    const body = parseBody(res, crudCreateSchema('socialPosts'), req.body);
    if (!body) return;

    const record = body as Record<string, unknown>;
    const problem = validatePost(record);
    if (problem) return fail(res, problem, 400);

    const now = new Date().toISOString();
    const scheduledAt = typeof record.scheduledAt === 'string' ? record.scheduledAt : '';
    const post: SocialPost = {
      id: typeof record.id === 'string' && record.id ? record.id : randomUUID(),
      name: String(record.name),
      body: typeof record.body === 'string' ? record.body : '',
      targetAccountIds: stringList(record.targetAccountIds),
      // A scheduled time makes it a queued post; without one it is a draft the user publishes
      // deliberately. Saving is never a publish.
      status: scheduledAt ? 'scheduled' : 'draft',
      ...(scheduledAt ? { scheduledAt } : {}),
      results: [],
      origin: record.inReplyToInboundId ? 'reply' : 'composer',
      ...(typeof record.inReplyToInboundId === 'string' ? { inReplyToInboundId: record.inReplyToInboundId } : {}),
      createdAt: (record.createdAt as string | undefined) ?? now,
      updatedAt: now,
    };

    socialPostRepository.add(post);
    addActivity({
      type: 'socialPosts.created',
      title: 'Social post saved',
      message: `${post.name} was ${post.status === 'scheduled' ? 'scheduled' : 'saved as a draft'}.`,
      tone: 'green',
      status: 'success',
      entityType: 'socialPosts',
      entityId: post.id,
    });
    respond(res, post, 201);
  });

  router.put('/posts/:id', (req, res) => {
    const body = parseBody(res, crudUpdateSchema(), req.body);
    if (!body) return;

    const existing = socialPostRepository.list().find((entry) => entry.id === req.params.id);
    if (!existing) return fail(res, `socialPosts entry not found: ${req.params.id}`, 404);
    // A published post is a record of something that happened; editing it would make the row
    // disagree with the network. Retrying is `publish`, not `put`.
    if (existing.status === 'publishing') {
      return fail(res, 'This post is being published right now.', 409);
    }

    const record = body as Record<string, unknown>;
    const problem = validatePost(record, existing);
    if (problem) return fail(res, problem, 400);

    const scheduledAt = typeof record.scheduledAt === 'string' ? record.scheduledAt : undefined;
    const updated = socialPostRepository.update(req.params.id!, {
      ...(typeof record.name === 'string' ? { name: record.name } : {}),
      ...(typeof record.body === 'string' ? { body: record.body } : {}),
      ...(record.targetAccountIds !== undefined ? { targetAccountIds: stringList(record.targetAccountIds) } : {}),
      ...(scheduledAt !== undefined
        ? { scheduledAt: scheduledAt || undefined, status: scheduledAt ? ('scheduled' as const) : ('draft' as const) }
        : {}),
      updatedAt: new Date().toISOString(),
    });
    if (!updated) return fail(res, `socialPosts entry not found: ${req.params.id}`, 404);

    addActivity({
      type: 'socialPosts.updated',
      title: 'Social post updated',
      message: `${updated.name} was updated.`,
      tone: 'purple',
      status: 'info',
      entityType: 'socialPosts',
      entityId: updated.id,
    });
    respond(res, updated);
  });

  router.delete('/posts/:id', (req, res) => {
    const existing = socialPostRepository.list().find((entry) => entry.id === req.params.id);
    if (!socialPostRepository.remove(req.params.id!)) {
      return fail(res, `socialPosts entry not found: ${req.params.id}`, 404);
    }
    addActivity({
      type: 'socialPosts.deleted',
      title: 'Social post deleted',
      message: `${existing?.name ?? req.params.id} was deleted.`,
      tone: 'amber',
      status: 'warning',
      entityType: 'socialPosts',
      entityId: req.params.id,
    });
    respond(res, true);
  });

  /**
   * Publish now.
   *
   * The refusals are the interesting half: a post that is already out, or already in flight, is a
   * **409** — the request is well formed, the state is wrong — and the service is what decides
   * that, so the queue tick and this route cannot disagree about it.
   */
  router.post('/posts/:id/publish', async (req, res) => {
    const post = socialPostRepository.list().find((entry) => entry.id === req.params.id);
    if (!post) return fail(res, `socialPosts entry not found: ${req.params.id}`, 404);

    try {
      const published = await publishPost(post);
      addActivity({
        type: 'socialPosts.published',
        title: 'Social post published',
        message: `${published.name} → ${published.status} (${published.results.length} target${
          published.results.length === 1 ? '' : 's'
        }).`,
        tone: published.status === 'failed' ? 'amber' : 'green',
        status: published.status === 'failed' ? 'warning' : 'success',
        entityType: 'socialPosts',
        entityId: published.id,
      });
      respond(res, published);
    } catch (error) {
      if (error instanceof SocialPostRefused) return fail(res, error.message, error.status);
      fail(res, error);
    }
  });

  return router;
}
