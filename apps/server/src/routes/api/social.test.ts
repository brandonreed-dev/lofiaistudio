import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import type { SocialAccount, SocialPlatformDef, SocialPost, SocialSummary } from '@lofiaistudio/shared';
import { socialPlatformBlocker } from '@lofiaistudio/shared';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * The Socials routes.
 *
 * Three things are worth pinning here, and none of them is a happy path a service test
 * already covers:
 *
 * 1. **A secret never reaches the wire.** The read is masked, and no activity row anywhere
 *    contains the plaintext — the assertion the auth suite makes for passwords.
 * 2. **A refusal is a 400 with the platform's own words**, not a 500 that reads like a
 *    server fault.
 * 3. **The catalogue the panel renders comes from the server**, so a tile cannot offer a
 *    platform this build cannot act on.
 */
let createSocialRouter: typeof import('./social.js').createSocialRouter;
let repos: typeof import('../../services/repositories/index.js');
let cloudKeys: typeof import('../../services/cloudKeys.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-social-route-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createSocialRouter } = await import('./social.js'));
  repos = await import('../../services/repositories/index.js');
  cloudKeys = await import('../../services/cloudKeys.js');

  app = express();
  app.use(express.json());
  app.use('/api/social', createSocialRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

/**
 * Seed one stored account, with its secrets encrypted exactly as the service stores them.
 *
 * Every test that needs an account seeds its own: a shared fixture written by one test and
 * read by another is what made the first draft of this file order-dependent.
 */
function seedAccount(): SocialAccount {
  const account: SocialAccount = {
    id: 'acc-1',
    platform: 'bluesky',
    name: 'LoFi',
    handle: '@lofi.bsky.social',
    enabled: true,
    status: 'connected',
    appSecret: cloudKeys.encrypt('super-secret-app-password'),
    accessToken: cloudKeys.encrypt('super-secret-access-token'),
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };
  repos.socialAccountRepository.replace([account]);
  return account;
}

describe('GET /api/social/platforms', () => {
  it('lists every platform with whether it is implemented and why not', async () => {
    const res = await apiRequest(app).get('/api/social/platforms').expect(200);

    const platforms = res.body.data as SocialPlatformDef[];
    expect(platforms.map((platform) => platform.id)).toContain('bluesky');
    expect(platforms.map((platform) => platform.id)).toContain('tiktok');

    const bluesky = platforms.find((platform) => platform.id === 'bluesky')!;
    expect(bluesky.implemented).toBe(true);
    expect(bluesky.blocker).toBeUndefined();
    expect(bluesky.credentials.map((spec) => spec.field)).toEqual(['handle', 'appPassword']);

    // Every unimplemented platform carries its reason, which is what the tile renders.
    for (const platform of platforms.filter((entry) => !entry.implemented)) {
      expect(platform.blocker, `${platform.id} needs a reason`).toBeTruthy();
    }
  });
});

describe('GET /api/social/summary', () => {
  it('answers real zeros on a fresh install', async () => {
    const res = await apiRequest(app).get('/api/social/summary').expect(200);

    expect(res.body.data as SocialSummary).toMatchObject({
      totalAccounts: 0,
      connectedAccounts: 0,
      unreadInbound: 0,
      followers: 0,
      followersReportedBy: 0,
      scheduledPosts: 0,
    });
  });
});

describe('account reads', () => {
  it('answers an empty list when nothing is connected', async () => {
    repos.socialAccountRepository.replace([]);

    const res = await apiRequest(app).get('/api/social/accounts').expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('masks every secret on the way out', async () => {
    seedAccount();

    const res = await apiRequest(app).get('/api/social/accounts').expect(200);

    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('super-secret-app-password');
    expect(raw).not.toContain('super-secret-access-token');
    expect(res.body.data[0].appSecret).toBe('super•••');
    expect(res.body.data[0].accessToken).toBe('super•••');
  });

  it('404s an account that is not there', async () => {
    const res = await apiRequest(app).get('/api/social/accounts/nope').expect(404);

    expect(res.body.error).toContain('not found');
  });
});

describe('POST /api/social/accounts/test', () => {
  it('reports a missing platform rather than throwing', async () => {
    const res = await apiRequest(app).post('/api/social/accounts/test').send({ platform: 'myspace' }).expect(200);

    // A draft that names nothing is a report, not a failed request: the dialog shows the
    // message beside the field, and a 400 would read as a server fault.
    expect(res.body.data).toMatchObject({ success: false, error: 'Choose a platform first.' });
  });

  it('reports the blocker for a platform this build cannot use', async () => {
    const res = await apiRequest(app).post('/api/social/accounts/test').send({ platform: 'tiktok' }).expect(200);

    expect(res.body.data.success).toBe(false);
    // Forwarded from the catalogue, so the wire and the tile cannot disagree.
    expect(res.body.data.error).toBe(socialPlatformBlocker('tiktok'));
  });
});

describe('POST /api/social/accounts', () => {
  it('refuses a platform outside the union with a 400', async () => {
    const res = await apiRequest(app).post('/api/social/accounts').send({ platform: 'myspace' }).expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Choose a platform first.');
  });

  it('refuses an unimplemented platform with its blocker, and stores nothing', async () => {
    repos.socialAccountRepository.replace([]);

    const res = await apiRequest(app).post('/api/social/accounts').send({ platform: 'instagram' }).expect(400);

    expect(res.body.error).toBe(socialPlatformBlocker('instagram'));
    expect(repos.socialAccountRepository.list()).toHaveLength(0);
  });

  it('refuses a Bluesky connect with no handle without calling the platform', async () => {
    const res = await apiRequest(app)
      .post('/api/social/accounts')
      .send({ platform: 'bluesky', appSecret: 'x' })
      .expect(400);

    expect(res.body.error).toContain('Enter the account handle');
    expect(repos.socialAccountRepository.list()).toHaveLength(0);
  });
});

describe('PUT /api/social/accounts/:id', () => {
  it('refuses a non-boolean switch', async () => {
    seedAccount();
    const res = await apiRequest(app).put('/api/social/accounts/acc-1').send({ enabled: 'false' }).expect(400);

    // `"false"` reads as *on* to a human and as truthy to a check, so the route refuses it
    // rather than writing a switch that cannot be turned off.
    expect(res.body.error).toBe('enabled must be a boolean');
  });

  it('refuses a platform outside the union', async () => {
    seedAccount();
    const res = await apiRequest(app).put('/api/social/accounts/acc-1').send({ platform: 'myspace' }).expect(400);

    expect(res.body.error).toContain('Unknown platform');
  });

  it('404s an account that is not there', async () => {
    const res = await apiRequest(app).put('/api/social/accounts/nope').send({ name: 'x' }).expect(404);

    expect(res.body.error).toContain('not found');
  });

  it('saves a rename and echoes the masked row', async () => {
    seedAccount();
    const res = await apiRequest(app).put('/api/social/accounts/acc-1').send({ name: 'Renamed' }).expect(200);

    expect(res.body.data).toMatchObject({ name: 'Renamed', appSecret: 'super•••' });
  });
});

describe('the post queue', () => {
  /** A stored post, newest created last so the ordering assertions mean something. */
  function seedPost(overrides: Partial<SocialPost> = {}): SocialPost {
    const post: SocialPost = {
      id: 'post-1',
      name: 'Release notes',
      body: 'v0.2 is out.',
      targetAccountIds: ['acc-1'],
      status: 'draft',
      results: [],
      origin: 'composer',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      ...overrides,
    };
    repos.socialPostRepository.replace([post]);
    return post;
  }

  it('saves a draft when no time is given, and a scheduled post when one is', async () => {
    const draft = await apiRequest(app)
      .post('/api/social/posts')
      .send({ name: 'Draft', body: 'copy', targetAccountIds: ['acc-1'] })
      .expect(201);

    expect(draft.body.data).toMatchObject({ status: 'draft', origin: 'composer' });
    expect(draft.body.data.scheduledAt).toBeUndefined();

    const queued = await apiRequest(app)
      .post('/api/social/posts')
      .send({ name: 'Queued', body: 'copy', targetAccountIds: ['acc-1'], scheduledAt: '2026-11-01T10:00:00.000Z' })
      .expect(201);

    // Saving a time is what queues it; saving is never a publish.
    expect(queued.body.data).toMatchObject({ status: 'scheduled', scheduledAt: '2026-11-01T10:00:00.000Z' });
  });

  it('refuses a schedule that cannot be parsed, because the queue reads it', async () => {
    const res = await apiRequest(app)
      .post('/api/social/posts')
      .send({ name: 'Bad', scheduledAt: 'tomorrow-ish' })
      .expect(400);

    expect(res.body.error).toContain('ISO timestamp');
  });

  it('refuses a target list that is not a list of strings', async () => {
    const res = await apiRequest(app)
      .post('/api/social/posts')
      .send({ name: 'Bad', targetAccountIds: [42] })
      .expect(400);

    expect(res.body.error).toContain('targetAccountIds');
  });

  it('refuses a post with no name, which the schema requires', async () => {
    const res = await apiRequest(app).post('/api/social/posts').send({ body: 'copy' }).expect(400);

    expect(res.body.error).toContain('Invalid request body');
  });

  it('lists newest first', async () => {
    repos.socialPostRepository.replace([
      { ...seedPost({ id: 'old' }), createdAt: '2026-10-01T00:00:00.000Z' },
      { ...seedPost({ id: 'new' }), createdAt: '2026-10-05T00:00:00.000Z' },
    ]);

    const res = await apiRequest(app).get('/api/social/posts').expect(200);

    expect((res.body.data as SocialPost[]).map((entry) => entry.id)).toEqual(['new', 'old']);
  });
  it('refuses an edit while the post is being published', async () => {
    seedPost({ status: 'publishing' });

    const res = await apiRequest(app).put('/api/social/posts/post-1').send({ body: 'changed' }).expect(409);

    expect(res.body.error).toContain('being published');
  });

  it('clears the schedule and returns the post to a draft when the time is emptied', async () => {
    seedPost({ status: 'scheduled', scheduledAt: '2026-11-01T10:00:00.000Z' });

    const res = await apiRequest(app).put('/api/social/posts/post-1').send({ scheduledAt: '' }).expect(200);

    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.scheduledAt).toBeUndefined();
  });

  it('404s an edit or a delete for a post that is not there', async () => {
    await apiRequest(app).put('/api/social/posts/nope').send({ body: 'x' }).expect(404);
    await apiRequest(app).delete('/api/social/posts/nope').expect(404);
  });

  it('404s publishing a post that is not there', async () => {
    const res = await apiRequest(app).post('/api/social/posts/nope/publish').expect(404);

    expect(res.body.error).toContain('not found');
  });

  it('answers 409 when publishing a post that is already out', async () => {
    seedPost({ status: 'published' });

    const res = await apiRequest(app).post('/api/social/posts/post-1/publish').expect(409);

    // 409, not 400: the request is well formed, the state is wrong.
    expect(res.body.error).toContain('already been published');
  });

  it('publishes a draft and records the per-target outcome on the row', async () => {
    seedAccount();
    seedPost({ targetAccountIds: ['acc-1'] });

    const res = await apiRequest(app).post('/api/social/posts/post-1/publish').expect(200);

    // No network is reachable in this suite, so the honest outcome is a recorded failure with the
    // reason — and the row keeps it, rather than the request pretending to have posted.
    expect(res.body.data.status).toBe('failed');
    expect(res.body.data.results[0]).toMatchObject({ accountId: 'acc-1', status: 'failed' });

    const activity = repos.activityRepository
      .list()
      .filter((entry) => entry.type === 'socialPosts.published')
      .at(-1);
    expect(activity?.message).toContain('Release notes');
  });
});

describe('the inbound feed', () => {
  it('answers an empty feed when nothing has synced', async () => {
    repos.socialInboundRepository.replace([]);

    const res = await apiRequest(app).get('/api/social/inbox').expect(200);

    expect(res.body.data).toEqual([]);
  });

  it('lists newest first, and marks an item read', async () => {
    repos.socialInboundRepository.replace([
      {
        id: 'old',
        accountId: 'acc-1',
        platformMessageId: 'm1',
        kind: 'reply',
        author: 'A',
        body: 'one',
        receivedAt: '2026-10-01T00:00:00.000Z',
        read: false,
      },
      {
        id: 'new',
        accountId: 'acc-1',
        platformMessageId: 'm2',
        kind: 'dm',
        author: 'B',
        body: 'two',
        receivedAt: '2026-10-05T00:00:00.000Z',
        read: false,
      },
    ]);

    const list = await apiRequest(app).get('/api/social/inbox').expect(200);
    expect(list.body.data.map((item: { id: string }) => item.id)).toEqual(['new', 'old']);

    const marked = await apiRequest(app).put('/api/social/inbox/new').send({ read: true }).expect(200);
    expect(marked.body.data.read).toBe(true);
  });

  it('refuses a non-boolean read flag and 404s an unknown item', async () => {
    repos.socialInboundRepository.replace([
      {
        id: 'i1',
        accountId: 'acc-1',
        platformMessageId: 'm1',
        kind: 'reply',
        author: 'A',
        body: 'one',
        receivedAt: '2026-10-01T00:00:00.000Z',
        read: false,
      },
    ]);

    await apiRequest(app).put('/api/social/inbox/i1').send({ read: 'false' }).expect(400);
    await apiRequest(app).put('/api/social/inbox/nope').send({ read: true }).expect(404);
  });

  it('404s a sync for an account that is not there', async () => {
    const res = await apiRequest(app).post('/api/social/accounts/nope/sync').expect(404);

    expect(res.body.error).toContain('not found');
  });

  it('answers 502 for a sync whose pass failed, with the reason on the result', async () => {
    // No network is reachable here, so the honest answer is a failed pass with its message — not a 200
    // claiming a sync happened.
    seedAccount();
    const res = await apiRequest(app).post('/api/social/accounts/acc-1/sync').expect(502);

    expect(res.body.data).toMatchObject({ accountId: 'acc-1', ok: false });
    expect(res.body.data.error).toBeTruthy();
  });

  it('syncs every account and answers an empty list when none is enabled', async () => {
    repos.socialAccountRepository.replace([]);

    const res = await apiRequest(app).post('/api/social/sync').expect(200);

    expect(res.body.data).toEqual([]);
  });
});

describe('GET /api/social/analytics', () => {
  it('answers the whole payload, with nothing recorded, and still states its limits', async () => {
    repos.socialAccountRepository.replace([]);
    repos.socialPostRepository.replace([]);
    repos.socialInboundRepository.replace([]);
    repos.socialMetricsRepository.replace([]);

    const res = await apiRequest(app).get('/api/social/analytics').expect(200);

    expect(res.body.data).toMatchObject({
      windowDays: 30,
      followers: { series: [], current: 0, netChange: 0 },
      engagement: { rows: [], total: 0 },
      publishing: { byDay: [], published: 0 },
      inbound: { total: 0, unread: 0, heatmap: [] },
    });
    // The limits travel with the numbers, so the panel cannot print a figure without them.
    expect(res.body.data.limits.length).toBeGreaterThan(0);
  });

  it('answers for the window it was asked for, and falls back to thirty for one it is not', async () => {
    expect((await apiRequest(app).get('/api/social/analytics?window=90').expect(200)).body.data.windowDays).toBe(90);
    // A stale bookmark is not a client bug: the payload says which window it actually answered for.
    expect((await apiRequest(app).get('/api/social/analytics?window=7').expect(200)).body.data.windowDays).toBe(30);
  });

  it('counts the snapshots and items that were recorded', async () => {
    const now = Date.now();
    seedAccount();
    repos.socialMetricsRepository.replace([
      { id: 's1', accountId: 'acc-1', capturedAt: new Date(now - 5 * 86_400_000).toISOString(), followers: 1200 },
      { id: 's2', accountId: 'acc-1', capturedAt: new Date(now - 86_400_000).toISOString(), followers: 1300 },
    ]);
    repos.socialInboundRepository.replace([
      {
        id: 'i1',
        accountId: 'acc-1',
        platformMessageId: 'm1',
        kind: 'reply',
        author: 'Priya',
        body: 'hi',
        receivedAt: new Date(now - 3_600_000).toISOString(),
        read: false,
      },
    ]);

    const res = await apiRequest(app).get('/api/social/analytics').expect(200);

    expect(res.body.data.followers).toMatchObject({ current: 1300, netChange: 100, accountsWithHistory: 1 });
    expect(res.body.data.inbound).toMatchObject({ total: 1, unread: 1, byKind: { reply: 1 } });
  });
});

describe('DELETE /api/social/accounts/:id', () => {
  it('404s an account that is not there', async () => {
    const res = await apiRequest(app).delete('/api/social/accounts/nope').expect(404);

    expect(res.body.error).toContain('not found');
  });

  it('removes the row and logs an activity event that carries no secret', async () => {
    seedAccount();
    const res = await apiRequest(app).delete('/api/social/accounts/acc-1').expect(200);

    expect(res.body.data).toBe(true);
    expect(repos.socialAccountRepository.list()).toHaveLength(0);

    const row = repos.activityRepository
      .list()
      .filter((entry) => entry.type === 'socialAccounts.deleted')
      .at(-1);
    expect(row).toMatchObject({ entityType: 'socialAccounts', message: 'LoFi was removed.' });

    // The whole activity log, not just this row: a credential must not be recorded anywhere.
    const log = JSON.stringify(repos.activityRepository.list());
    expect(log).not.toContain('super-secret-app-password');
    expect(log).not.toContain('super-secret-access-token');
  });
});

describe('the X PIN flow', () => {
  /** A fetch double for X's two token calls and the identity call. */
  function xNetwork() {
    const calls: string[] = [];
    const impl = async (url: string) => {
      calls.push(url);
      if (url.includes('/oauth/request_token')) {
        return new Response('oauth_token=req&oauth_token_secret=reqs&oauth_callback_confirmed=true', {
          status: 200,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
      }
      if (url.includes('/oauth/access_token')) {
        return new Response(
          'oauth_token=acctokenvalue123&oauth_token_secret=accesssecret-1234567890&screen_name=lofi&user_id=42',
          {
            status: 200,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          },
        );
      }
      if (url.includes('/2/users/me')) {
        return new Response(
          JSON.stringify({
            data: { id: '42', name: 'LoFi', username: 'lofi', public_metrics: { followers_count: 900 } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    };
    return { impl: impl as unknown as typeof import('../../services/ssrfGuard.js').safeFetch, calls };
  }

  function withXRouter() {
    const { impl, calls } = xNetwork();
    const xApp = express();
    xApp.use(express.json());
    xApp.use('/api/social', createSocialRouter({ fetchImpl: impl }));
    return { app: xApp, calls };
  }

  it('mints an authorisation URL and an opaque pending handle, keeping no server state', async () => {
    const { app: xApp } = withXRouter();

    const res = await apiRequest(xApp)
      .post('/api/social/x/authorize')
      .send({ clientId: 'ck', clientSecret: 'cs' })
      .expect(200);

    expect(res.body.data.url).toContain('oauth_token=req');
    // The request-token secret travels back encrypted: the browser never sees it, and a restart
    // between the two steps costs nothing because nothing is held in memory.
    expect(res.body.data.pending).not.toContain('reqs');
    expect(res.body.data.pending.length).toBeGreaterThan(20);
  });

  it('completes the flow, verifies the identity, and stores only masked secrets', async () => {
    const { app: xApp } = withXRouter();
    repos.socialAccountRepository.replace([]);

    const started = await apiRequest(xApp)
      .post('/api/social/x/authorize')
      .send({ clientId: 'ck', clientSecret: 'cs' })
      .expect(200);

    const res = await apiRequest(xApp)
      .post('/api/social/x/complete')
      .send({ pending: started.body.data.pending, pin: '1234567', name: 'LoFi on X' });
    expect(res.status).toBe(201);

    expect(res.body.data).toMatchObject({ platform: 'x', name: 'LoFi on X', handle: '@lofi', status: 'connected' });
    // Nothing the wire can read: the token, its secret and the consumer secret are all masked.
    expect(JSON.stringify(res.body)).not.toContain('accesssecret-1234567890');
    expect(res.body.data.accessToken).toContain('•••');
    expect(res.body.data.tokenSecret).toContain('•••');
    expect(res.body.data.appSecret).toContain('•••');
  });

  it('refuses a complete call whose pending handle it cannot read', async () => {
    const { app: xApp } = withXRouter();

    const res = await apiRequest(xApp)
      .post('/api/social/x/complete')
      .send({ pending: 'not-a-handle', pin: '1234567' })
      .expect(400);

    expect(res.body.error).toBeTruthy();
  });
});
