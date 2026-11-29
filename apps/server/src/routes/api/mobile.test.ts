import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../../test-utils/cleanupStore.js';
import { apiRequest } from '../../test-utils/transportAuth.js';

/**
 * Mobile pairing.
 *
 * What is pinned here is the honesty of the two answers a user actually sees: **why** a Studio
 * cannot be paired (bind, network, account — each its own sentence, never a disabled button) and
 * that pairing mints a real, revocable `lofi_` token for the caller rather than a second kind of
 * secret. The transport gate that accepts that credential on a request without a launch token is
 * pinned in `transportSecurity.test.ts` and `websocket/index.test.ts`.
 */
let createMobileRouter: typeof import('./mobile.js').createMobileRouter;
let mobileHostInfo: typeof import('./mobile.js').mobileHostInfo;
let describeMobileHost: typeof import('./mobile.js').describeMobileHost;
let auth: typeof import('../../services/auth/index.js');
let repos: typeof import('../../services/repositories/index.js');
let app: Express;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'lofi-mobile-test-'));
  process.env.LOFIAISTUDIO_CONFIG_DIR = root;
  ({ createMobileRouter, mobileHostInfo, describeMobileHost } = await import('./mobile.js'));
  auth = await import('../../services/auth/index.js');
  repos = await import('../../services/repositories/index.js');

  app = express();
  app.use(express.json());
  app.use('/api/mobile', createMobileRouter());
});

afterAll(async () => {
  await cleanupIsolatedStore(root);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function seedUser(id: string, role = 'owner') {
  repos.userRepository.add({
    id,
    name: `User ${id}`,
    email: `${id}@test`,
    role,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as never);
}

describe('describeMobileHost', () => {
  // The three refusals, in the order a user has to fix them. Each is a sentence, never an empty
  // string that renders as a disabled button explaining nothing.
  it('names the bind first, and warns that the link is plain HTTP', () => {
    const host = describeMobileHost({ lanMode: false, port: 3001, addresses: ['192.168.1.20'], authEnabled: true });

    expect(host.pairable).toBe(false);
    expect(host.reason).toContain('LOFIAISTUDIO_LAN');
    expect(host.reason).toContain('plain HTTP');
  });

  it('says the network came back empty when LAN is on but nothing was found', () => {
    const host = describeMobileHost({ lanMode: true, port: 3001, addresses: [], authEnabled: true });

    expect(host.pairable).toBe(false);
    expect(host.reason).toContain('No LAN address');
    expect(host.urls).toEqual([]);
  });

  it('is pairable once there is a bind, an address and an account', () => {
    const host = describeMobileHost({ lanMode: true, port: 4321, addresses: ['192.168.1.20'], authEnabled: true });

    expect(host).toEqual({
      lanMode: true,
      port: 4321,
      addresses: ['192.168.1.20'],
      urls: ['http://192.168.1.20:4321'],
      pairable: true,
    });
  });
});

describe('GET /api/mobile/host', () => {
  it('says LAN access is off, and what to do about it, on a loopback bind', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '');

    const res = await apiRequest(app).get('/api/mobile/host').expect(200);

    expect(res.body.data.lanMode).toBe(false);
    expect(res.body.data.pairable).toBe(false);
    expect(res.body.data.reason).toContain('LOFIAISTUDIO_LAN');
    // The plain-HTTP warning is part of the answer, not a footnote in the docs.
    expect(res.body.data.reason).toContain('plain HTTP');
  });

  it('lists a URL per LAN address once LAN mode is on', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    vi.stubEnv('PORT', '4321');

    const res = await apiRequest(app).get('/api/mobile/host').expect(200);

    expect(res.body.data.lanMode).toBe(true);
    expect(res.body.data.port).toBe(4321);
    expect(res.body.data.urls).toHaveLength(res.body.data.addresses.length);
    for (const url of res.body.data.urls) expect(url).toMatch(/^http:\/\/\d+\.\d+\.\d+\.\d+:4321$/);
  });

  it('refuses to pair before an account exists, and says so', () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    vi.stubEnv('PORT', '3001');
    // `isAuthEnabled` reflects the stored setting; a store with no accounts is off.
    auth.setAuthEnabled(false);

    const host = mobileHostInfo();

    expect(host.pairable).toBe(false);
    expect(host.reason).toContain('Create an account first');
  });
});

describe('paired devices', () => {
  it('lists only the mobile tokens owned by the signed-in user', async () => {
    auth.setAuthEnabled(true);
    seedUser('owner-devices');
    const { token: session } = auth.createSession('owner-devices');
    auth.createApiToken({ userId: 'owner-devices', name: 'Pixel', scopes: ['read', 'write'], kind: 'mobile' });
    auth.createApiToken({ userId: 'owner-devices', name: 'CLI', scopes: ['read'] });

    const res = await apiRequest(app).get('/api/mobile/devices').set('Authorization', `Bearer ${session}`).expect(200);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({ name: 'Pixel', kind: 'mobile' });
    // The hash is never in the payload.
    expect(res.body.data[0]).not.toHaveProperty('tokenHash');
  });

  it('revokes a device, and refuses one that belongs to somebody else', async () => {
    auth.setAuthEnabled(true);
    seedUser('owner-revoke');
    seedUser('owner-other');
    const { token: session } = auth.createSession('owner-revoke');
    const mine = auth.createApiToken({
      userId: 'owner-revoke',
      name: 'Pixel',
      scopes: ['read', 'write'],
      kind: 'mobile',
    });
    const theirs = auth.createApiToken({
      userId: 'owner-other',
      name: 'Their phone',
      scopes: ['read', 'write'],
      kind: 'mobile',
    });

    await apiRequest(app)
      .delete(`/api/mobile/devices/${theirs.summary.id}`)
      .set('Authorization', `Bearer ${session}`)
      .expect(404);

    await apiRequest(app)
      .delete(`/api/mobile/devices/${mine.summary.id}`)
      .set('Authorization', `Bearer ${session}`)
      .expect(200);

    expect(auth.listApiTokensForUser('owner-revoke').some((token) => token.id === mine.summary.id)).toBe(false);
  });

  it('lets a paired device revoke its own token', async () => {
    // The phone's "Unpair this device" flow: it authenticates with the very token it is
    // revoking. The route must answer before the credential disappears, and the next call
    // with that token must fail rather than appear to succeed.
    auth.setAuthEnabled(true);
    seedUser('owner-self');
    const { token: session } = auth.createSession('owner-self');
    const paired = auth.createApiToken({
      userId: 'owner-self',
      name: 'Phone',
      scopes: ['read', 'write'],
      kind: 'mobile',
    });

    const listed = await apiRequest(app)
      .get('/api/mobile/devices')
      .set('Authorization', `Bearer ${session}`)
      .expect(200);
    expect(listed.body.data.some((token: { id: string }) => token.id === paired.summary.id)).toBe(true);

    await apiRequest(app)
      .delete(`/api/mobile/devices/${paired.summary.id}`)
      .set('Authorization', `Bearer ${paired.token}`)
      .expect(200);

    expect(auth.listApiTokensForUser('owner-self').some((token) => token.id === paired.summary.id)).toBe(false);
    await apiRequest(app).get('/api/mobile/devices').set('Authorization', `Bearer ${paired.token}`).expect(401);
  });
});

describe('POST /api/mobile/pair', () => {
  it('mints a device token for the signed-in user, and returns it once', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    vi.stubEnv('PORT', '3001');
    auth.setAuthEnabled(true);
    seedUser('owner-1');
    const { token: session } = auth.createSession('owner-1');

    const res = await apiRequest(app)
      .post('/api/mobile/pair')
      .set('Authorization', `Bearer ${session}`)
      .send({ name: 'Brandon’s Pixel' })
      .expect(201);

    expect(res.body.data.token).toMatch(/^lofi_/);
    expect(res.body.data.label).toBe('Brandon’s Pixel');
    expect(res.body.data.host.pairable).toBe(true);

    // It is an ordinary personal API token: revocable, hash-at-rest, full write scope.
    const stored = auth.getApiTokenByToken(res.body.data.token);
    expect(stored?.userId).toBe('owner-1');
    expect(stored?.scopes).toEqual(['read', 'write']);
    expect(auth.listApiTokensForUser('owner-1')).toHaveLength(1);

    // The raw token never reaches the activity feed.
    const activity = repos.activityRepository.list();
    expect(activity.some((row) => row.message.includes(res.body.data.token))).toBe(false);
    expect(activity.some((row) => row.type === 'mobile.device.paired')).toBe(true);
  });

  it('falls back to a neutral label, and trims what it is given', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    auth.setAuthEnabled(true);
    seedUser('owner-2');
    const { token: session } = auth.createSession('owner-2');

    const unnamed = await apiRequest(app)
      .post('/api/mobile/pair')
      .set('Authorization', `Bearer ${session}`)
      .send({})
      .expect(201);
    const trimmed = await apiRequest(app)
      .post('/api/mobile/pair')
      .set('Authorization', `Bearer ${session}`)
      .send({ name: '   Tablet   ' })
      .expect(201);

    expect(unnamed.body.data.label).toBe('Mobile device');
    expect(trimmed.body.data.label).toBe('Tablet');
  });

  it('answers 401 without a credential once auth is enforced', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    auth.setAuthEnabled(true);

    const res = await apiRequest(app).post('/api/mobile/pair').send({ name: 'Phone' });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Authentication required');
  });

  it('explains the prerequisite instead of minting a token nobody owns', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '1');
    auth.setAuthEnabled(false);

    const res = await apiRequest(app).post('/api/mobile/pair').send({ name: 'Phone' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Create an account first');
  });

  it('refuses while LAN mode is off, naming the variable', async () => {
    vi.stubEnv('LOFIAISTUDIO_LAN', '');
    auth.setAuthEnabled(true);
    seedUser('owner-3');
    const { token: session } = auth.createSession('owner-3');

    const res = await apiRequest(app)
      .post('/api/mobile/pair')
      .set('Authorization', `Bearer ${session}`)
      .send({ name: 'Phone' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('LOFIAISTUDIO_LAN');
  });
});
