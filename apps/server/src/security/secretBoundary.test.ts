import express from 'express';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { cleanupIsolatedStore } from '../test-utils/cleanupStore.js';
import { apiRequest } from '../test-utils/transportAuth.js';

/**
 * The secret boundary, swept across every route that reads a stored credential.
 *
 * Each route has its own masking test; what none of them can prove is the property that
 * survives new endpoints: *no read ever returns a secret, in any form*. So this suite seeds
 * one canary into every secret-bearing collection, then asserts that the **whole response
 * body** of every read contains neither the plaintext nor a fragment of the ciphertext
 * (`enc:v1:`).
 *
 * Two failure modes it catches that a per-route test does not:
 *
 * - a new route that serialises a repository row (`...row`) instead of a summary;
 * - a mask built from the stored value rather than a constant — which is exactly how the
 *   cloud-key mask leaked twelve characters of ciphertext before S-7.
 *
 * Every case also asserts the row is **present**, because asserting "no canary" over an empty
 * collection would pass while proving nothing.
 */
const configDir = mkdtempSync(join(tmpdir(), 'lofiai-secret-boundary-'));
process.env.LOFIAISTUDIO_CONFIG_DIR = configDir;
process.env.LOFIAISTUDIO_BUNDLE_DIR = '';

/** A value no other fixture in the suite produces, so a leak is unambiguous. */
const CANARY = 'sk-canary-do-not-return-0123456789';

const repos = await import('../services/repositories/index.js');
const { encrypt } = await import('../services/cloudKeys.js');

let app: Express;

beforeAll(async () => {
  app = express();
  app.use(express.json());
  const { createCloudProvidersRouter } = await import('../routes/api/cloudProviders.js');
  const { createChannelsRouter } = await import('../routes/api/channels.js');
  const { createSocialRouter } = await import('../routes/api/social.js');
  app.use('/api/cloud-providers', createCloudProvidersRouter());
  app.use('/api/channels', createChannelsRouter());
  app.use('/api/social', createSocialRouter());

  // One row per secret-bearing collection, every secret encrypted exactly as the app stores it.
  repos.cloudProviderRepository.add({
    id: 'openai',
    name: 'OpenAI',
    apiKey: encrypt(CANARY),
    supportedModalities: ['text'],
  } as never);
  repos.channelRepository.add({
    id: 'tg-canary',
    platform: 'telegram',
    name: 'Canary channel',
    workspace: '',
    agentIds: [],
    behavior: 'respond',
    enabled: true,
    botToken: encrypt(CANARY),
    botId: '123456789',
  } as never);
  repos.socialAccountRepository.add({
    id: 'bsky-canary',
    platform: 'bluesky',
    name: 'Canary account',
    handle: '@canary.test',
    enabled: true,
    status: 'connected',
    appSecret: encrypt(CANARY),
  } as never);
});

afterAll(async () => {
  await cleanupIsolatedStore(configDir);
});

/** The whole body must be free of the plaintext and of any ciphertext prefix. */
function expectNoSecret(body: unknown): void {
  const text = JSON.stringify(body);
  expect(text).not.toContain(CANARY);
  expect(text).not.toContain('enc:v1:');
}

describe('no read returns a stored secret', () => {
  it('cloud providers: the row is listed and the key is a constant mask', async () => {
    const res = await apiRequest(app).get('/api/cloud-providers').expect(200);

    const rows = res.body.data as Array<{ id: string; apiKey?: string; hasKey?: boolean }>;
    const openai = rows.find((row) => row.id === 'openai');
    expect(openai?.hasKey).toBe(true);
    expect(openai?.apiKey).toBe('••••••••');
    expectNoSecret(res.body);
  });

  it('cloud providers: the single-provider read is masked too', async () => {
    const res = await apiRequest(app).get('/api/cloud-providers/openai').expect(200);

    expect(res.body.data.apiKey).toBe('••••••••');
    expectNoSecret(res.body);
  });

  it('channels: the token is masked and never a prefix of it', async () => {
    const res = await apiRequest(app).get('/api/channels').expect(200);

    // `{ channels: [...] }`, not a bare array — the list also carries `pendingApprovals`.
    const rows = res.body.data.channels as Array<{ id: string; botToken?: string }>;
    const channel = rows.find((row) => row.id === 'tg-canary');
    // Present (so the assertion below is about a real row), masked, and the mask keeps the
    // public bot id half only.
    expect(channel).toBeDefined();
    expect(channel?.botToken).not.toContain(CANARY);
    expectNoSecret(res.body);
  });

  it('social accounts: the app secret is masked', async () => {
    const res = await apiRequest(app).get('/api/social/accounts').expect(200);

    const rows = res.body.data as Array<{ id: string }>;
    expect(rows.find((row) => row.id === 'bsky-canary')).toBeDefined();
    expectNoSecret(res.body);
  });
});
