import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authRateLimit, createRateLimit, rateLimitDisabled, webhookRateLimit } from './rateLimit.js';

/**
 * Rate limiting for the auth entry points and the webhook trigger.
 *
 * The suite normally runs with limiting disabled (`vitest.config.ts`), which is why
 * these tests clear the flag themselves: the limiter has to be exercised for real,
 * including the 429 it returns.
 */
const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  delete process.env.LOFIAISTUDIO_DISABLE_RATE_LIMIT;
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

/** App with a single POST route behind `limiter`. */
function guardedApp(limiter: ReturnType<typeof createRateLimit>) {
  const app = express();
  app.use(express.json());
  app.post('/login', limiter, (_req, res) => res.json({ success: true, data: { ok: true } }));
  return app;
}

describe('rate limiting', () => {
  it('allows requests up to the limit, then answers 429 in the API envelope', async () => {
    const app = guardedApp(createRateLimit({ windowMs: 60_000, limit: 3, message: 'slow down' }));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await request(app).post('/login').expect(200);
    }

    const blocked = await request(app).post('/login').expect(429);
    expect(blocked.body).toEqual({ success: false, error: 'slow down' });
  });

  it('is off entirely when LOFIAISTUDIO_DISABLE_RATE_LIMIT=1', async () => {
    process.env.LOFIAISTUDIO_DISABLE_RATE_LIMIT = '1';
    expect(rateLimitDisabled()).toBe(true);

    const app = guardedApp(createRateLimit({ windowMs: 60_000, limit: 1, message: 'slow down' }));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(app).post('/login').expect(200);
    }
  });

  it('keeps the auth limit tight: ten attempts per address per window', async () => {
    const app = guardedApp(authRateLimit());
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(app).post('/login').expect(200);
    }
    await request(app).post('/login').expect(429);
  });

  it('gives the webhook trigger a burst allowance rather than a lockout', async () => {
    const app = guardedApp(webhookRateLimit());
    for (let attempt = 0; attempt < 25; attempt += 1) {
      await request(app).post('/login').expect(200);
    }
  });

  it('reports the allowance in the standard RateLimit header (draft-7)', async () => {
    const app = guardedApp(createRateLimit({ windowMs: 60_000, limit: 5, message: 'slow down' }));
    const response = await request(app).post('/login').expect(200);

    // draft-7 combines the fields into one header, e.g. `limit=5, remaining=4, reset=60`.
    const header = String(response.headers.ratelimit);
    expect(header).toContain('limit=5');
    expect(header).toContain('remaining=4');
  });
});
