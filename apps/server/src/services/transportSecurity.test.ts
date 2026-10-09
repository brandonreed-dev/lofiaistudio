import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  allowedHostnames,
  allowedOrigins,
  bindHost,
  headerToken,
  hostnameOf,
  isHostAllowed,
  isOriginAllowed,
  isStaticMediaRequest,
  lanModeEnabled,
  launchToken,
  launchTokenIsConfigured,
  tokenMatches,
  transportSecurity,
  TRANSPORT_TOKEN_HEADER,
  TRANSPORT_TOKEN_QUERY,
} from './transportSecurity.js';

/**
 * Localhost transport security.
 *
 * The API is reachable by any page the user visits, so these are the controls that
 * stand between a random website and the server's file, skill and code endpoints:
 * a per-launch token, a `Host` allowlist (DNS rebinding) and an `Origin` allowlist
 * (cross-site requests). Each is pinned here, along with the two deliberate
 * exemptions (`/health` and media under `/api/files`).
 */
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

/** Minimal app: the guard plus three routes, one of which serves "media". */
function guardedApp(options: Parameters<typeof transportSecurity>[0] = {}) {
  const app = express();
  app.use(transportSecurity(options));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/files/lofiaistudio/images/a.png', (_req, res) => res.send('media'));
  app.get('/api/settings', (_req, res) => res.json({ success: true }));
  return app;
}

describe('launch token', () => {
  it('uses LOFIAISTUDIO_LAUNCH_TOKEN when the launcher set one', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'launcher-token';
    expect(launchToken()).toBe('launcher-token');
    expect(launchTokenIsConfigured()).toBe(true);
  });

  it('generates one per process when unset, and keeps it stable', () => {
    delete process.env.LOFIAISTUDIO_LAUNCH_TOKEN;
    const first = launchToken();
    expect(first).not.toBe('');
    expect(launchToken()).toBe(first);
    expect(launchTokenIsConfigured()).toBe(false);
  });

  it('matches exactly, and rejects missing, empty and near-miss values', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    expect(tokenMatches('the-token')).toBe(true);
    expect(tokenMatches('the-token ')).toBe(false);
    expect(tokenMatches('the-toke')).toBe(false);
    expect(tokenMatches('')).toBe(false);
    expect(tokenMatches(undefined)).toBe(false);
  });

  it('reads the token from the header only, never the query string', () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const withHeader = { headers: { [TRANSPORT_TOKEN_HEADER]: 'the-token' } };
    const withQuery = { headers: {}, query: { [TRANSPORT_TOKEN_QUERY]: 'the-token' } };

    expect(headerToken(withHeader as never)).toBe('the-token');
    expect(headerToken(withQuery as never)).toBeUndefined();
  });
});

describe('host and origin allowlists', () => {
  it('strips the port, and handles IPv6 brackets', () => {
    expect(hostnameOf('127.0.0.1:3001')).toBe('127.0.0.1');
    expect(hostnameOf('LocalHost:5173')).toBe('localhost');
    expect(hostnameOf('[::1]:3001')).toBe('[::1]');
  });

  it('accepts this machine and the app origins, and nothing else', () => {
    expect(isHostAllowed('127.0.0.1:3001')).toBe(true);
    expect(isHostAllowed('localhost:5173')).toBe(true);
    expect(isHostAllowed('[::1]:3001')).toBe(true);
    expect(isHostAllowed('evil.example.com')).toBe(false);
    expect(isHostAllowed(undefined)).toBe(false);
  });

  it('takes extra hostnames from LOFIAISTUDIO_ALLOWED_HOSTS', () => {
    process.env.LOFIAISTUDIO_ALLOWED_HOSTS = 'studio.lan, other.lan';
    expect(allowedHostnames().has('studio.lan')).toBe(true);
    expect(isHostAllowed('studio.lan:3001')).toBe(true);
    expect(isHostAllowed('other.lan')).toBe(true);
  });

  it('allows the app origins and requests without an Origin, but no other site', () => {
    expect(isOriginAllowed(undefined)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173')).toBe(true);
    expect(allowedOrigins().size).toBeGreaterThan(0);
    expect(isOriginAllowed('https://evil.example.com')).toBe(false);
  });
});

describe('LAN mode', () => {
  it('is off by default: loopback bind, host checks active', () => {
    delete process.env.LOFIAISTUDIO_LAN;
    expect(lanModeEnabled()).toBe(false);
    expect(bindHost()).toBe('127.0.0.1');
    expect(isHostAllowed('evil.example.com')).toBe(false);
    expect(isOriginAllowed('https://evil.example.com')).toBe(false);
  });

  it('binds every interface and relaxes the allowlists when opted in', () => {
    process.env.LOFIAISTUDIO_LAN = '1';
    expect(lanModeEnabled()).toBe(true);
    expect(bindHost()).toBe('0.0.0.0');
    expect(isHostAllowed('192.168.1.20:3001')).toBe(true);
    expect(isOriginAllowed('http://192.168.1.20:5173')).toBe(true);
  });
});
describe('transportSecurity middleware', () => {
  it('rejects an API request with no token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp()).get('/api/settings');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('accepts an API request that presents the token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(200);
  });

  it('rejects a spoofed Host, which is what DNS rebinding looks like', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set('Host', 'evil.example.com')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toContain('Host not allowed');
  });

  it('rejects a cross-site Origin even with a valid token', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp())
      .get('/api/settings')
      .set('Origin', 'https://evil.example.com')
      .set(TRANSPORT_TOKEN_HEADER, 'the-token');
    expect(res.status).toBe(403);
    expect(String(res.body.error)).toContain('Origin not allowed');
  });

  it('leaves /health open so a supervisor can probe it', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp()).get('/health');
    expect(res.status).toBe(200);
  });

  it('leaves media open (no header possible), but not to cross-site loads', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const app = guardedApp();
    const media = '/api/files/lofiaistudio/images/a.png';

    expect((await request(app).get(media)).status).toBe(200);
    expect((await request(app).get(media).set('Sec-Fetch-Site', 'same-origin')).status).toBe(200);

    const crossSite = await request(app).get(media).set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
  });

  it('does not require the token when mounted with requireToken: false', async () => {
    process.env.LOFIAISTUDIO_LAUNCH_TOKEN = 'the-token';
    const res = await request(guardedApp({ requireToken: false })).get('/api/settings');
    expect(res.status).toBe(200);
  });
});

describe('isStaticMediaRequest', () => {
  it('recognises both the mounted and unmounted spellings', () => {
    expect(isStaticMediaRequest({ originalUrl: '/api/files/comfyui/a.png' } as never)).toBe(true);
    expect(isStaticMediaRequest({ url: '/files/unsloth/a.mp4' } as never)).toBe(true);
    expect(isStaticMediaRequest({ originalUrl: '/api/settings' } as never)).toBe(false);
  });
});
